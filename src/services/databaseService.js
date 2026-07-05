import { pool } from '../config/database.js';

// User operations
export const UserService = {
  // `role` defaults to 'user' and is never taken from arbitrary client input
  // at the signup call site (authController.signup does not accept or pass
  // a role field) — the only code path that can create a user with
  // role='admin' is the operator-run scripts/promoteToAdmin.js script
  // updating an existing row, never account creation itself.
  async create(userData) {
    const { id, email, username, passwordHash, xp = 0, level = 1, role = 'user' } = userData;
    await pool.execute(
      'INSERT INTO users (id, email, username, password_hash, xp, level, role) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [id, email, username, passwordHash, xp, level, role]
    );
    return { id, email, username, xp, level, role };
  },

  async findByEmail(email) {
    const [rows] = await pool.execute('SELECT * FROM users WHERE email = ?', [email]);
    return rows[0] || null;
  },

  async findById(id) {
    const [rows] = await pool.execute('SELECT * FROM users WHERE id = ?', [id]);
    return rows[0] || null;
  },

  async update(id, updateData) {
    if (!updateData || Object.keys(updateData).length === 0) {
      return await this.findById(id);
    }
    const fields = Object.keys(updateData).map(key => `${key} = ?`).join(', ');
    const values = Object.values(updateData);
    values.push(id);
    
    await pool.execute(`UPDATE users SET ${fields} WHERE id = ?`, values);
    return await this.findById(id);
  }
};

// Expense operations
export const ExpenseService = {
  async create(expenseData) {
    const { id, userId, amount, category, description, date, mood } = expenseData;
    await pool.execute(
      'INSERT INTO expenses (id, user_id, amount, category, description, date, mood) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [id, userId, amount, category, description, date, mood]
    );
    return { id, userId, amount, category, description, date, mood };
  },

  // Builds the shared WHERE clause for findByUserId/count so the two stay in
  // sync by construction rather than by convention (the double-query bug this
  // fixed happened precisely because the filtered-count and filtered-list
  // queries were written independently and could drift).
  _buildFilterClause(userId, options = {}) {
    let clause = 'WHERE user_id = ?';
    const params = [userId];

    if (options.month && options.year) {
      clause += ' AND DATE_FORMAT(date, "%Y-%m") = ?';
      params.push(`${options.year}-${String(options.month).padStart(2, '0')}`);
    }

    if (options.category) {
      clause += ' AND category = ?';
      params.push(options.category);
    }

    return { clause, params };
  },

  async findByUserId(userId, options = {}) {
    const { clause, params } = this._buildFilterClause(userId, options);

    const allowedSortColumns = ['date', 'amount', 'category', 'created_at'];
    const sortBy = allowedSortColumns.includes(options.sortBy) ? options.sortBy : 'date';
    const order = options.order === 'ASC' ? 'ASC' : 'DESC';

    let query = `SELECT * FROM expenses ${clause} ORDER BY ${sortBy} ${order}`;

    const limit = Number(options.limit);
    if (Number.isInteger(limit) && limit > 0) {
      query += ` LIMIT ${limit}`;

      const skip = Number(options.skip);
      if (Number.isInteger(skip) && skip > 0) {
        query += ` OFFSET ${skip}`;
      }
    }

    const [rows] = await pool.query(query, params);
    return rows;
  },

  // Real COUNT(*) against the same filters as findByUserId, used for
  // pagination totals. Replaces the previous approach in
  // expensesController.getExpenses(), which issued a second full
  // findByUserId() call with no LIMIT just to read `.length` off the
  // returned array — i.e. it fetched every matching row from the database on
  // every single page request merely to count them.
  async count(userId, options = {}) {
    const { clause, params } = this._buildFilterClause(userId, options);
    const [rows] = await pool.query(`SELECT COUNT(*) as count FROM expenses ${clause}`, params);
    return Number(rows[0]?.count || 0);
  },

  // Fetches expenses within an inclusive [start, end] date range for a user,
  // optionally filtered by category, using a real SQL BETWEEN clause instead
  // of "fetch everything, filter in JavaScript." This backs
  // insightsController's analytics/financial-health/anomaly endpoints, which
  // previously called `findByUserId(userId)` with no filters at all — loading
  // a user's *entire* expense history into Node memory on every request to
  // insights/summary, insights/pie, insights/health, and insights/anomalies,
  // then filtering/aggregating with array methods. That pattern gets
  // progressively slower (and more memory-hungry) as a user's expense count
  // grows into the thousands, while this query lets MySQL use the existing
  // idx_user_date index to do the filtering.
  async findByUserIdInRange(userId, start, end, options = {}) {
    let query = 'SELECT * FROM expenses WHERE user_id = ? AND date BETWEEN ? AND ?';
    const params = [userId, start, end];

    if (options.category) {
      query += ' AND category = ?';
      params.push(options.category);
    }

    query += ' ORDER BY date DESC';
    const [rows] = await pool.query(query, params);
    return rows;
  },

  // Aggregate spend-by-category within a date range, computed in SQL via
  // GROUP BY rather than reduced over an in-memory array — used by
  // insights/summary and insights/pie, which only ever need the aggregate,
  // never the individual rows.
  async getCategoryTotalsInRange(userId, start, end) {
    const [rows] = await pool.query(
      `SELECT category, SUM(amount) as total, COUNT(*) as count
       FROM expenses
       WHERE user_id = ? AND date BETWEEN ? AND ?
       GROUP BY category`,
      [userId, start, end]
    );
    return rows.map((row) => ({
      category: row.category,
      total: parseFloat(row.total),
      count: Number(row.count)
    }));
  },

  async findById(id, userId) {
    const [rows] = await pool.execute('SELECT * FROM expenses WHERE id = ? AND user_id = ?', [id, userId]);
    return rows[0] || null;
  },

  async update(id, userId, updateData) {
    if (!updateData || Object.keys(updateData).length === 0) {
      return await this.findById(id, userId);
    }
    const fields = Object.keys(updateData).map(key => `${key} = ?`).join(', ');
    const values = Object.values(updateData);
    values.push(id, userId);
    
    await pool.execute(`UPDATE expenses SET ${fields} WHERE id = ? AND user_id = ?`, values);
    return await this.findById(id, userId);
  },

  async delete(id, userId) {
    const [result] = await pool.execute('DELETE FROM expenses WHERE id = ? AND user_id = ?', [id, userId]);
    return result.affectedRows > 0;
  },

  async getSummary(userId, month, year) {
    const monthStr = `${year}-${String(month).padStart(2, '0')}`;
    const [rows] = await pool.execute(
      'SELECT category, SUM(amount) as total FROM expenses WHERE user_id = ? AND DATE_FORMAT(date, "%Y-%m") = ? GROUP BY category',
      [userId, monthStr]
    );
    
    const byCategory = {};
    let total = 0;
    rows.forEach(row => {
      byCategory[row.category] = parseFloat(row.total);
      total += parseFloat(row.total);
    });
    
    const [countResult] = await pool.execute(
      'SELECT COUNT(*) as count FROM expenses WHERE user_id = ? AND DATE_FORMAT(date, "%Y-%m") = ?',
      [userId, monthStr]
    );
    
    return {
      month: monthStr,
      total,
      byCategory,
      count: countResult[0].count
    };
  }
};

// Budget operations
export const BudgetService = {
  async create(budgetData) {
    const { id, userId, category, limit, month } = budgetData;
    await pool.execute(
      'INSERT INTO budgets (id, user_id, category, limit_amount, month) VALUES (?, ?, ?, ?, ?)',
      [id, userId, category, limit, month]
    );
    return { id, userId, category, limit, month };
  },

  // `options.sortBy`/`options.order` are pushed into the SQL ORDER BY clause
  // rather than sorted in memory by the caller (the previous approach in
  // budgetsController.getBudgets), following the same allow-listed-column
  // pattern as ExpenseService.findByUserId. `month` stays a positional
  // second argument (not folded into `options`) to avoid a breaking change
  // for the several existing call sites that pass it directly.
  async findByUserId(userId, month = null, options = {}) {
    let query = 'SELECT * FROM budgets WHERE user_id = ?';
    const params = [userId];

    if (month) {
      query += ' AND month = ?';
      params.push(month);
    }

    const allowedSortColumns = ['created_at', 'month', 'category', 'limit_amount'];
    const sortBy = allowedSortColumns.includes(options.sortBy) ? options.sortBy : 'created_at';
    const order = options.order === 'ASC' ? 'ASC' : 'DESC';
    query += ` ORDER BY ${sortBy} ${order}`;

    const [rows] = await pool.execute(query, params);
    return rows;
  }

  // NOTE: a `getStatus()` method previously lived here, duplicating the
  // percentage/alert-band logic that also existed (with different band
  // definitions) in Budget.calculateStatus() and
  // AIChatService.calculateBudgetAnalytics(). It has been removed in favor of
  // the single canonical implementation in src/shared/budgetStatus.js,
  // consumed directly by budgetsController.getBudgetStatus(). See that
  // module's header comment for the full history of the duplication.
};

// Token operations
export const TokenService = {
  async create(tokenData) {
    const { id, userId, token, type = 'refresh', expiresAt } = tokenData;
    const normalizedExpiresAt = expiresAt instanceof Date ? expiresAt : new Date(expiresAt);
    await pool.execute(
      'INSERT INTO tokens (id, user_id, token, type, expires_at) VALUES (?, ?, ?, ?, ?)',
      [id, userId, token, type, normalizedExpiresAt]
    );
    return { id, userId, token, type, expiresAt: normalizedExpiresAt };
  },

  async findByToken(token) {
    const [rows] = await pool.execute(
      'SELECT * FROM tokens WHERE token = ? AND expires_at > NOW()',
      [token]
    );
    return rows[0] || null;
  },

  async deleteByToken(token) {
    const [result] = await pool.execute('DELETE FROM tokens WHERE token = ?', [token]);
    return result.affectedRows > 0;
  },

  async deleteExpired() {
    const [result] = await pool.execute('DELETE FROM tokens WHERE expires_at <= NOW()');
    return result.affectedRows;
  }
};

// Achievement operations
export const AchievementService = {
  async create(achievementData) {
    const { id, userId, badge, description } = achievementData;
    await pool.execute(
      'INSERT INTO achievements (id, user_id, badge, description) VALUES (?, ?, ?, ?)',
      [id, userId, badge, description]
    );
    return { id, userId, badge, description };
  },

  // Batch insert for the achievement-check flow (gamifyController.js), which
  // previously issued one INSERT per newly-earned badge sequentially. A
  // single multi-row INSERT is both fewer round-trips and atomic per call —
  // either all newly-earned badges in this check are recorded or none are,
  // rather than a partial set surviving a mid-loop failure.
  async createMany(achievements) {
    if (!achievements.length) return [];
    const values = achievements.map(({ id, userId, badge, description }) => [id, userId, badge, description]);
    await pool.query(
      'INSERT INTO achievements (id, user_id, badge, description) VALUES ?',
      [values]
    );
    return achievements;
  },

  async findByUserId(userId) {
    const [rows] = await pool.execute(
      'SELECT * FROM achievements WHERE user_id = ? ORDER BY earned_at DESC',
      [userId]
    );
    return rows;
  },

  async findByUserIdAndBadge(userId, badge) {
    const [rows] = await pool.execute(
      'SELECT * FROM achievements WHERE user_id = ? AND badge = ?',
      [userId, badge]
    );
    return rows[0] || null;
  }
};

// Notification operations
export const NotificationService = {
  async create(notificationData) {
    const { id, userId, type, title, message, data = null } = notificationData;
    await pool.execute(
      'INSERT INTO notifications (id, user_id, type, title, message, data) VALUES (?, ?, ?, ?, ?, ?)',
      [id, userId, type, title, message, JSON.stringify(data)]
    );
    return { id, userId, type, title, message, data };
  },

  async findByUserId(userId, options = {}) {
    const allowedSortColumns = ['created_at', 'read_status', 'type'];
    const sortBy = allowedSortColumns.includes(options.sortBy) ? options.sortBy : 'created_at';
    const order = options.order === 'ASC' ? 'ASC' : 'DESC';

    const [rows] = await pool.query(
      `SELECT * FROM notifications WHERE user_id = ? ORDER BY ${sortBy} ${order}`,
      [userId]
    );
    return rows.map(row => ({
      ...row,
      data: (() => {
        if (!row.data) return null;
        if (typeof row.data === 'string') {
          try {
            return JSON.parse(row.data);
          } catch (e) {
            return null;
          }
        }
        return row.data;
      })()
    }));
  },

  async markAsRead(id, userId) {
    const [result] = await pool.execute(
      'UPDATE notifications SET read_status = TRUE WHERE id = ? AND user_id = ?',
      [id, userId]
    );
    return result.affectedRows > 0;
  }
};

// Chat operations
export const ChatService = {
  async createSession(sessionData) {
    const { id, userId, title } = sessionData;
    await pool.execute(
      'INSERT INTO chat_sessions (id, user_id, title) VALUES (?, ?, ?)',
      [id, userId, title]
    );
    return { id, userId, title };
  },

  async findSessionsByUserId(userId, options = {}) {
    const allowedSortColumns = ['created_at', 'updated_at', 'title', 'status'];
    const sortBy = allowedSortColumns.includes(options.sortBy) ? options.sortBy : 'created_at';
    const order = options.order === 'ASC' ? 'ASC' : 'DESC';

    const [rows] = await pool.query(
      `SELECT * FROM chat_sessions WHERE user_id = ? ORDER BY ${sortBy} ${order}`,
      [userId]
    );
    return rows;
  },

  async findSessionById(id, userId) {
    const [rows] = await pool.execute(
      'SELECT * FROM chat_sessions WHERE id = ? AND user_id = ?',
      [id, userId]
    );
    return rows[0] || null;
  },

  async updateSession(id, userId, updateData) {
    if (!updateData || Object.keys(updateData).length === 0) {
      return await this.findSessionById(id, userId);
    }
    const fields = Object.keys(updateData).map(key => `${key} = ?`).join(', ');
    const values = Object.values(updateData);
    values.push(id, userId);
    
    await pool.execute(`UPDATE chat_sessions SET ${fields} WHERE id = ? AND user_id = ?`, values);
    return await this.findSessionById(id, userId);
  },

  async deleteSession(id, userId) {
    const [result] = await pool.execute(
      'DELETE FROM chat_sessions WHERE id = ? AND user_id = ?',
      [id, userId]
    );
    return result.affectedRows > 0;
  },

  async createMessage(messageData) {
    const { id, sessionId, userId, role, content } = messageData;
    await pool.execute(
      'INSERT INTO chat_messages (id, session_id, user_id, role, content) VALUES (?, ?, ?, ?, ?)',
      [id, sessionId, userId, role, content]
    );
    return { id, sessionId, userId, role, content };
  },

  async findMessagesBySessionId(sessionId, userId) {
    const [rows] = await pool.execute(
      'SELECT * FROM chat_messages WHERE session_id = ? AND user_id = ? ORDER BY created_at ASC',
      [sessionId, userId]
    );
    return rows;
  }
};

// Savings goals operations
export const SavingsGoalService = {
  async create(goalData) {
    const {
      id,
      userId,
      title,
      targetAmount,
      currentAmount = 0,
      targetDate = null,
      status = 'active',
      notes = null
    } = goalData;

    await pool.execute(
      'INSERT INTO savings_goals (id, user_id, title, target_amount, current_amount, target_date, status, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [id, userId, title, targetAmount, currentAmount, targetDate, status, notes]
    );

    return await this.findById(id, userId);
  },

  async findByUserId(userId, options = {}) {
    let query = 'SELECT * FROM savings_goals WHERE user_id = ?';
    const params = [userId];

    if (options.status) {
      query += ' AND status = ?';
      params.push(options.status);
    }

    const allowedSortColumns = ['updated_at', 'created_at', 'target_date', 'target_amount', 'current_amount', 'title'];
    const sortBy = allowedSortColumns.includes(options.sortBy) ? options.sortBy : 'updated_at';
    const order = options.order === 'ASC' ? 'ASC' : 'DESC';
    query += ` ORDER BY ${sortBy} ${order}`;

    const [rows] = await pool.query(query, params);
    return rows;
  },

  async findById(id, userId) {
    const [rows] = await pool.execute(
      'SELECT * FROM savings_goals WHERE id = ? AND user_id = ?',
      [id, userId]
    );
    return rows[0] || null;
  },

  async update(id, userId, updateData) {
    if (!updateData || Object.keys(updateData).length === 0) {
      return await this.findById(id, userId);
    }

    const fields = Object.keys(updateData).map(key => `${key} = ?`).join(', ');
    const values = Object.values(updateData);
    values.push(id, userId);

    await pool.execute(`UPDATE savings_goals SET ${fields} WHERE id = ? AND user_id = ?`, values);
    return await this.findById(id, userId);
  },

  async delete(id, userId) {
    const [result] = await pool.execute(
      'DELETE FROM savings_goals WHERE id = ? AND user_id = ?',
      [id, userId]
    );
    return result.affectedRows > 0;
  },

  async addContribution(id, userId, amount) {
    await pool.execute(
      `
      UPDATE savings_goals
      SET
        current_amount = current_amount + ?,
        status = CASE
          WHEN current_amount + ? >= target_amount THEN 'completed'
          ELSE status
        END
      WHERE id = ? AND user_id = ?
      `,
      [amount, amount, id, userId]
    );
    return await this.findById(id, userId);
  },

  async getSummary(userId) {
    const [rows] = await pool.execute(
      `
      SELECT
        COUNT(*) as total_goals,
        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed_goals,
        COALESCE(SUM(target_amount), 0) as total_target_amount,
        COALESCE(SUM(current_amount), 0) as total_saved_amount
      FROM savings_goals
      WHERE user_id = ?
      `,
      [userId]
    );

    const summary = rows[0] || {
      total_goals: 0,
      completed_goals: 0,
      total_target_amount: 0,
      total_saved_amount: 0
    };

    const totalTarget = parseFloat(summary.total_target_amount || 0);
    const totalSaved = parseFloat(summary.total_saved_amount || 0);

    return {
      totalGoals: Number(summary.total_goals || 0),
      completedGoals: Number(summary.completed_goals || 0),
      totalTargetAmount: totalTarget,
      totalSavedAmount: totalSaved,
      completionPercent: totalTarget > 0 ? Math.round((totalSaved / totalTarget) * 10000) / 100 : 0
    };
  }
};

// Recurring expenses operations
export const RecurringExpenseService = {
  async create(recurringData) {
    const {
      id,
      userId,
      amount,
      category,
      description = null,
      mood = null,
      cadence,
      startDate,
      endDate = null,
      isActive = true,
      lastGeneratedAt = null
    } = recurringData;

    await pool.execute(
      `
      INSERT INTO recurring_expenses
      (id, user_id, amount, category, description, mood, cadence, start_date, end_date, is_active, last_generated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [id, userId, amount, category, description, mood, cadence, startDate, endDate, isActive, lastGeneratedAt]
    );

    return await this.findById(id, userId);
  },

  async findByUserId(userId, options = {}) {
    let query = 'SELECT * FROM recurring_expenses WHERE user_id = ?';
    const params = [userId];

    if (options.activeOnly) {
      query += ' AND is_active = TRUE';
    }

    const allowedSortColumns = ['created_at', 'start_date', 'amount', 'category'];
    const sortBy = allowedSortColumns.includes(options.sortBy) ? options.sortBy : 'created_at';
    const order = options.order === 'ASC' ? 'ASC' : 'DESC';
    query += ` ORDER BY ${sortBy} ${order}`;

    const [rows] = await pool.query(query, params);
    return rows;
  },

  async findById(id, userId) {
    const [rows] = await pool.execute(
      'SELECT * FROM recurring_expenses WHERE id = ? AND user_id = ?',
      [id, userId]
    );
    return rows[0] || null;
  },

  async update(id, userId, updateData) {
    if (!updateData || Object.keys(updateData).length === 0) {
      return await this.findById(id, userId);
    }

    const fields = Object.keys(updateData).map((key) => `${key} = ?`).join(', ');
    const values = Object.values(updateData);
    values.push(id, userId);

    await pool.execute(`UPDATE recurring_expenses SET ${fields} WHERE id = ? AND user_id = ?`, values);
    return await this.findById(id, userId);
  },

  async delete(id, userId) {
    const [result] = await pool.execute(
      'DELETE FROM recurring_expenses WHERE id = ? AND user_id = ?',
      [id, userId]
    );
    return result.affectedRows > 0;
  }
};

// System operations
export const SystemService = {
  async ping() {
    const [rows] = await pool.query('SELECT 1 as ok');
    return rows?.[0]?.ok === 1;
  }
};
