const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const path = require('path');
const os = require('os');

const app = express();
const PORT = process.env.PORT || 3000;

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
            status TEXT DEFAULT 'قيد الانتظار',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);
    }
});

// معرفة اسم السيرفر (مفيد لاختبار Load Balancer)
app.get('/api/server-info', (req, res) => {
    res.json({ hostname: os.hostname(), time: new Date().toISOString() });
});

// جلب كل المواعيد (للوحة التحكم)
app.get('/api/appointments', (req, res) => {
    db.all('SELECT * FROM appointments ORDER BY id DESC', [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// إضافة موعد جديد
app.post('/api/appointments', (req, res) => {
    const { patient_name, phone, service, doctor, date } = req.body;
    if (!patient_name || !phone || !service || !doctor || !date) {
        return res.status(400).json({ error: 'جميع الحقول مطلوبة' });
    }
    const sql = 'INSERT INTO appointments (patient_name, phone, service, doctor, date) VALUES (?, ?, ?, ?, ?)';
    db.run(sql, [patient_name, phone, service, doctor, date], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.status(201).json({ id: this.lastID, message: 'تم حجز الموعد بنجاح!' });
    });
});

// تحديث حالة الموعد (تأكيد / إلغاء)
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
});
