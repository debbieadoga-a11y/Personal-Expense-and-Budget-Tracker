const express = require('express');
const mysql = require('mysql2/promise');
const bcrypt = require('bcrypt');
const session = require('express-session');
require('dotenv').config();

const app = express();

app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static('public'));

app.use(session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false
}));

async function start() {
    const db = await mysql.createConnection({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    allowPublicKeyRetrieval: true
});

    console.log('Database connected successfully!');

    // Register a new user
    app.post('/register', async (req, res) => {
        try {
            const { email, password } = req.body;

            if (!email || !password || password.length < 6) {
                return res.json({
                    success: false,
                    message: 'Enter an email and password of at least 6 characters.'
                });
            }

            const hash = await bcrypt.hash(password, 10);

            await db.execute(
                'INSERT INTO Users (email, password_hash) VALUES (?, ?)',
                [email, hash]
            );

            res.json({ success: true, message: 'Registration successful! Please log in.' });
        } catch (err) {
            res.json({ success: false, message: 'Email already exists or registration failed.' });
        }
    });

    // Log in
    app.post('/login', async (req, res) => {
        const { email, password } = req.body;

        const [users] = await db.execute(
            'SELECT * FROM Users WHERE email = ?',
            [email]
        );

        if (users.length === 0 ||
            !(await bcrypt.compare(password, users[0].password_hash))) {
            return res.json({ success: false, message: 'Incorrect email or password.' });
        }

        req.session.userId = users[0].id;
        res.json({ success: true, message: 'Login successful!' });
    });

    // Add a transaction
    app.post('/transactions', async (req, res) => {
        if (!req.session.userId) {
            return res.json({ success: false, message: 'Please log in first.' });
        }

        const { type, category, amount, description, date } = req.body;

        if (!['income', 'expense'].includes(type) ||
            !category || !Number.isFinite(Number(amount)) ||
            Number(amount) <= 0 || !date) {
            return res.json({ success: false, message: 'Enter valid transaction details.' });
        }

        await db.execute(
            `INSERT INTO Transactions
            (user_id, type, category, amount, description, transaction_date)
            VALUES (?, ?, ?, ?, ?, ?)`,
            [req.session.userId, type, category, amount, description || '', date]
        );

        res.json({ success: true, message: 'Transaction added!' });
    });

    // View transactions and calculate totals
    app.get('/transactions', async (req, res) => {
        if (!req.session.userId) {
            return res.json({ success: false, message: 'Please log in.' });
        }

        const [transactions] = await db.execute(
            'SELECT * FROM Transactions WHERE user_id = ? ORDER BY transaction_date DESC',
            [req.session.userId]
        );

        const [totals] = await db.execute(
            `SELECT
            SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END) AS income,
            SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END) AS expenses
            FROM Transactions WHERE user_id = ?`,
            [req.session.userId]
        );

        const income = Number(totals[0].income || 0);
        const expenses = Number(totals[0].expenses || 0);

        res.json({
            success: true,
            transactions,
            income: income.toFixed(2),
            expenses: expenses.toFixed(2),
            balance: (income - expenses).toFixed(2)
        });
    });

    // Delete a transaction
    app.delete('/transactions/:id', async (req, res) => {
        if (!req.session.userId) {
            return res.json({ success: false, message: 'Please log in.' });
        }

        await db.execute(
            'DELETE FROM Transactions WHERE id = ? AND user_id = ?',
            [req.params.id, req.session.userId]
        );

        res.json({ success: true, message: 'Transaction deleted.' });
    });

    // Log out
    app.post('/logout', (req, res) => {
        req.session.destroy(() => {
            res.json({ success: true, message: 'Logged out.' });
        });
    });

    app.listen(3000, () => {
        console.log('Server running at http://localhost:3000');
    });
}

start().catch(err => console.log(err));