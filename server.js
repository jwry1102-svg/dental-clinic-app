const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const path = require('path');
const os = require('os');

const app = express();
const PORT = process.env.PORT || 3000;

// بيانات دخول الأدمن (يمكنكِ تغييرها)
const ADMIN_USER = 'admin';
const ADMIN_PASS = '123456';

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// إعداد قاعدة البيانات
const db = new sqlite3.Database('./clinic.db', (err) => {
    if (err) console.error(err.message);
    else {
        console.log('Connected to SQLite database.');
        db.run(`CREATE TABLE IF NOT EXISTS appointments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            patient_name TEXT NOT NULL,
            phone TEXT NOT NULL,
            service TEXT NOT NULL,
            doctor TEXT NOT NULL,
            date TEXT NOT NULL,
            time TEXT NOT NULL DEFAULT '10:00',
            status TEXT DEFAULT 'قيد الانتظار',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`, () => {
            // إضافة عمود time إن كان الجدول قديماً
            db.run('ALTER TABLE appointments ADD COLUMN time TEXT NOT NULL DEFAULT "10:00"', () => {});
        });
    }
});

// معلومات السيرفر
app.get('/api/server-info', (req, res) => {
    res.json({ hostname: os.hostname(), time: new Date().toISOString() });
});

// تسجيل دخول الأدمن
app.post('/api/login', (req, res) => {
    const { username, password } = req.body;
    if (username === ADMIN_USER && password === ADMIN_PASS) {
        return res.json({ success: true, token: 'clinic-admin-token-2026' });
    }
    res.status(401).json({ success: false, error: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
});

// جلب كل المواعيد مع دعم البحث والفلترة
app.get('/api/appointments', (req, res) => {
    const { search, status } = req.query;
    let sql = 'SELECT * FROM appointments WHERE 1=1';
    const params = [];

    if (search) {
        sql += ' AND (patient_name LIKE ? OR phone LIKE ? OR doctor LIKE ?)';
        params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (status && status !== 'الكل') {
        sql += ' AND status = ?';
        params.push(status);
    }
    sql += ' ORDER BY id DESC';

    db.all(sql, params, (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// إحصائيات للرسوم البيانية
app.get('/api/stats', (req, res) => {
    db.all('SELECT service, doctor, status FROM appointments', [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        const stats = {
            total: rows.length,
            confirmed: rows.filter(r => r.status === 'مؤكد').length,
            pending: rows.filter(r => r.status === 'قيد الانتظار').length,
            byService: {},
            byDoctor: {}
        };
        rows.forEach(r => {
            stats.byService[r.service] = (stats.byService[r.service] || 0) + 1;
            stats.byDoctor[r.doctor] = (stats.byDoctor[r.doctor] || 0) + 1;
        });
        res.json(stats);
    });
});

// إضافة موعد جديد مع منع التعارض
app.post('/api/appointments', (req, res) => {
    const { patient_name, phone, service, doctor, date, time } = req.body;
    if (!patient_name || !phone || !service || !doctor || !date || !time) {
        return res.status(400).json({ error: 'جميع الحقول مطلوبة' });
    }

    // التحقق من عدم وجود حجز لنفس الطبيب في نفس اليوم والوقت
    const checkSql = 'SELECT id FROM appointments WHERE doctor = ? AND date = ? AND time = ?';
    db.get(checkSql, [doctor, date, time], (err, row) => {
        if (err) return res.status(500).json({ error: err.message });
        if (row) {
            return res.status(409).json({ error: 'هذا الموعد محجوز مسبقاً لنفس الطبيب! يرجى اختيار وقت آخر.' });
        }

        const sql = 'INSERT INTO appointments (patient_name, phone, service, doctor, date, time) VALUES (?, ?, ?, ?, ?, ?)';
        db.run(sql, [patient_name, phone, service, doctor, date, time], function(err) {
            if (err) return res.status(500).json({ error: err.message });
            res.status(201).json({ id: this.lastID, message: 'تم حجز الموعد بنجاح!' });
        });
    });
});

// تحديث حالة الموعد
app.put('/api/appointments/:id', (req, res) => {
    const { status } = req.body;
    db.run('UPDATE appointments SET status = ? WHERE id = ?', [status, req.params.id], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: 'تم تحديث الحالة بنجاح' });
    });
});

// حذف موعد
app.delete('/api/appointments/:id', (req, res) => {
    db.run('DELETE FROM appointments WHERE id = ?', [req.params.id], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: 'تم حذف الموعد' });
    });
});

app.listen(PORT, () => {
    console.log(`Dental Clinic Server running on port ${PORT}`);
    
}
    // الاستعلام عن حالة الموعد وعدد الحالات التي أمام المريض
app.get('/api/check-status', (req, res) => {
    const phone = (req.query.phone || '').trim();
    if (!phone) {
        return res.status(400).json({ error: 'يرجى إدخال رقم الهاتف' });
    }

    // جلب أحدث موعد للمريض بهذا الرقم
    db.get(
        `SELECT * FROM appointments WHERE phone = ? ORDER BY id DESC LIMIT 1`,
        [phone],
        (err, appointment) => {
            if (err) return res.status(500).json({ error: 'خطأ في قاعدة البيانات' });
            if (!appointment) return res.status(404).json({ error: 'لا يوجد حجز مسجّل بهذا الرقم' });

            // حساب عدد الحالات المسجّلة قبله في نفس اليوم ونفس الطبيب
            db.get(
                `SELECT COUNT(*) AS ahead FROM appointments 
                 WHERE date = ? AND doctor = ? AND id < ?`,
                [appointment.date, appointment.doctor, appointment.id],
                (err2, countRow) => {
                    if (err2) return res.status(500).json({ error: 'خطأ في حساب الترتيب' });

                    res.json({
                        patient_name: appointment.patient_name,
                        doctor: appointment.doctor,
                        service: appointment.service,
                        date: appointment.date,
                        time: appointment.time || '10:00',
                        status: appointment.status,
                        ahead: countRow ? countRow.ahead : 0
                    });
                }
            );
        }
    );
});
);
