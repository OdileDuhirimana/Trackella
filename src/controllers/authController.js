import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import { body } from 'express-validator';
import { UserService, TokenService } from '../services/databaseService.js';
import { signToken, verifyToken } from '../middleware/auth.js';
import { 
  validateEmail, 
  validatePassword, 
  validateUsername,
  handleValidationErrors 
} from '../middleware/security.js';

export async function signup(req, res, next) {
  try {
    const { email, password, username } = req.body;
    if (!email || !password) return res.status(400).json({ error: 'email and password required' });
    
    // Check if user already exists
    const existingUser = await UserService.findByEmail(email);
    if (existingUser) return res.status(409).json({ error: 'Email already registered' });
    
    const id = uuidv4();
    const passwordHash = await bcrypt.hash(password, 10);
    const userData = { 
      id, 
      email, 
      username: username || email.split('@')[0], 
      passwordHash, 
      xp: 0, 
      level: 1
    };
    
    // Create user
    const user = await UserService.create(userData);
    
    // Generate tokens
    const accessToken = signToken({ id: user.id, email: user.email }, { expiresIn: '15m' });
    const refreshToken = signToken({ id: user.id, type: 'refresh' }, { expiresIn: '7d' });
    
    // Store refresh token
    await TokenService.create({
      id: uuidv4(),
      userId: user.id,
      token: refreshToken,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
    });
    
    res.status(201).json({ 
      user: { id: user.id, email: user.email, username: user.username }, 
      accessToken,
      refreshToken 
    });
  } catch (e) { next(e); }
}

export async function login(req, res, next) {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ error: 'email and password required' });
    
    const user = await UserService.findByEmail(email);
    if (!user) return res.status(401).json({ error: 'Invalid credentials' });
    
    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) return res.status(401).json({ error: 'Invalid credentials' });
    
    // Generate tokens
    const accessToken = signToken({ id: user.id, email: user.email }, { expiresIn: '15m' });
    const refreshToken = signToken({ id: user.id, type: 'refresh' }, { expiresIn: '7d' });
    
    // Store refresh token
    await TokenService.create({
      id: uuidv4(),
      userId: user.id,
      token: refreshToken,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
    });
    
    res.json({ 
      user: { id: user.id, email: user.email, username: user.username }, 
      accessToken,
      refreshToken 
    });
  } catch (e) { next(e); }
}

export async function refreshToken(req, res, next) {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) return res.status(400).json({ error: 'refresh token required' });

    const decoded = verifyToken(refreshToken);
    if (decoded?.type !== 'refresh') {
      return res.status(401).json({ error: 'Invalid refresh token type' });
    }

    const tokenRecord = await TokenService.findByToken(refreshToken);
    if (!tokenRecord) return res.status(401).json({ error: 'Invalid or expired refresh token' });
    if (tokenRecord.user_id !== decoded.id) {
      return res.status(401).json({ error: 'Refresh token does not match user' });
    }

    const user = await UserService.findById(tokenRecord.user_id);
    if (!user) return res.status(401).json({ error: 'User not found' });

    // Rotate tokens for better security
    const accessToken = signToken({ id: user.id, email: user.email }, { expiresIn: '15m' });
    const nextRefreshToken = signToken({ id: user.id, type: 'refresh' }, { expiresIn: '7d' });
    await TokenService.deleteByToken(refreshToken);
    await TokenService.create({
      id: uuidv4(),
      userId: user.id,
      token: nextRefreshToken,
      type: 'refresh',
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
    });

    res.json({ accessToken, refreshToken: nextRefreshToken });
  } catch (e) { next(e); }
}

export async function logout(req, res, next) {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) return res.status(400).json({ error: 'refresh token required' });
    
    await TokenService.deleteByToken(refreshToken);
    
    res.json({ message: 'Logged out successfully' });
  } catch (e) { next(e); }
}

// Validation rules
export const validateSignup = [
  validateEmail,
  validatePassword,
  validateUsername,
  handleValidationErrors
];

export const validateLogin = [
  validateEmail,
  body('password')
    .notEmpty()
    .withMessage('Password is required'),
  handleValidationErrors
];

export const validateRefreshToken = [
  body('refreshToken')
    .notEmpty()
    .withMessage('Refresh token is required')
    .isJWT()
    .withMessage('Invalid refresh token format'),
  handleValidationErrors
];

export const validateLogout = [
  body('refreshToken')
    .notEmpty()
    .withMessage('Refresh token is required'),
  handleValidationErrors
];
