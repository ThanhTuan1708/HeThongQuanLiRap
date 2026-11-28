const router = require('express').Router();
const { body } = require('express-validator');
const validate = require('../middleware/validate');
const { protect } = require('../middleware/auth');
const { register, login, getMe, logout } = require('../controllers/auth.controller');

router.post('/register', [
    body('fullName').isString().trim().notEmpty().withMessage('Tên là bắt buộc')
        .isLength({ max: 100 }).withMessage('Tên tối đa 100 ký tự'),
    body('email').isString().trim().isEmail().withMessage('Email không hợp lệ'),
    body('password').isString().isLength({ min: 6, max: 128 }).withMessage('Mật khẩu từ 6 đến 128 ký tự'),
    body('phone').optional({ values: 'falsy' }).isString().trim()
        .matches(/^[0-9+\s-]{8,15}$/).withMessage('Số điện thoại không hợp lệ'),
    validate
], register);

router.post('/login', [
    body('email').isString().trim().isEmail().withMessage('Email không hợp lệ'),
    body('password').isString().notEmpty().withMessage('Mật khẩu là bắt buộc'),
    validate
], login);

router.get('/me', protect, getMe);
router.post('/logout', protect, logout);

module.exports = router;
