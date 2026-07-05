// Comprehensive smoke test for Trackella API with MySQL
import { spawn } from 'child_process';
import fetch from 'node-fetch';

const wait = (ms) => new Promise(r=>setTimeout(r,ms));

async function waitForServer(baseUrl, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(baseUrl + '/health');
      if (response.ok) return true;
    } catch (e) {
      // Keep retrying until timeout.
    }
    await wait(500);
  }
  return false;
}

async function run() {
  console.log('🚀 Starting Trackella API smoke test...');

  const dbHost = process.env.SMOKE_DB_HOST || process.env.DB_HOST || 'localhost';
  const dbUser = process.env.SMOKE_DB_USER || process.env.DB_USER || 'root';
  const dbPassword = process.env.SMOKE_DB_PASSWORD || process.env.DB_PASSWORD || '';
  const dbName = process.env.SMOKE_DB_NAME || process.env.DB_NAME || 'trackella_test';
  const dbPort = process.env.SMOKE_DB_PORT || process.env.DB_PORT || '3306';
  
  const server = spawn('node', ['src/app.js'], { 
    cwd: process.cwd(), 
    env: { 
      ...process.env, 
      PORT: '3456', 
      JWT_SECRET: 'test_secret_12345',
      DB_HOST: dbHost,
      DB_USER: dbUser,
      DB_PASSWORD: dbPassword,
      DB_NAME: dbName,
      DB_PORT: dbPort,
      NODE_ENV: 'test'
    } 
  });
  
  server.stdout.on('data', d => process.stdout.write(d.toString()));
  server.stderr.on('data', d => process.stderr.write(d.toString()));

  try {
    const base = 'http://localhost:3456';
    console.log('⏳ Waiting for server to start...');
    const isServerReady = await waitForServer(base, 20000);
    if (!isServerReady) {
      throw new Error('Server failed to start. Check MySQL connection or environment variables.');
    }

    let testResults = {
      passed: 0,
      failed: 0,
      tests: []
    };

    const test = (name, fn) => {
      testResults.tests.push({ name, fn });
    };

    const runTests = async () => {
      for (const { name, fn } of testResults.tests) {
        try {
          console.log(`🧪 Testing: ${name}`);
          await fn();
          testResults.passed++;
          console.log(`✅ ${name} - PASSED`);
        } catch (e) {
          testResults.failed++;
          console.log(`❌ ${name} - FAILED: ${e.message}`);
        }
      }
    };

    // Test 1: Health Check
    test('Health Check', async () => {
      const r = await fetch(base + '/health');
      const data = await r.json();
      if (!r.ok || data.status !== 'ok') throw new Error('Health check failed');
    });

    // Test 2: User Registration
    test('User Registration', async () => {
    const email = `user${Date.now()}@test.com`;
      const password = 'SecurePass123!';
      const username = `testuser${Date.now()}`;
      
      const r = await fetch(base + '/api/auth/signup', { 
        method: 'POST', 
        headers: { 'content-type': 'application/json' }, 
        body: JSON.stringify({ email, password, username }) 
      });
      const data = await r.json();
    if (!r.ok) throw new Error('Signup failed: ' + JSON.stringify(data));
      
      // Store for later tests
      global.testUser = {
        email,
        password,
        username,
        token: data.accessToken,
        refreshToken: data.refreshToken
      };
    });

    // Test 3: User Login
    test('User Login', async () => {
      const r = await fetch(base + '/api/auth/login', { 
        method: 'POST', 
        headers: { 'content-type': 'application/json' }, 
        body: JSON.stringify({ email: global.testUser.email, password: global.testUser.password }) 
      });
      const data = await r.json();
      if (!r.ok) throw new Error('Login failed: ' + JSON.stringify(data));
      global.testUser.token = data.accessToken; // Update token
      global.testUser.refreshToken = data.refreshToken;
    });

    // Test 3b: Refresh Token Rotation
    test('Refresh Token Rotation', async () => {
      const r = await fetch(base + '/api/auth/refresh', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refreshToken: global.testUser.refreshToken })
      });
      const data = await r.json();
      if (!r.ok) throw new Error('Refresh failed: ' + JSON.stringify(data));
      if (!data.accessToken || !data.refreshToken) throw new Error('Refresh response missing tokens');
      global.testUser.token = data.accessToken;
      global.testUser.refreshToken = data.refreshToken;
    });

    // Test 4: Add Expenses
    test('Add Expenses', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}`, 'content-type': 'application/json' };
    const expenses = [
      { amount: 12.5, description: 'Starbucks coffee', mood: 'bored' },
      { amount: 45.0, description: 'Uber ride to office', mood: 'stressed' },
        { amount: 9.99, description: 'Netflix subscription', mood: 'happy' },
        { amount: 25.0, description: 'Lunch at restaurant', mood: 'happy' },
        { amount: 15.0, description: 'Gas station', mood: 'calm' }
      ];
      
      for (const expense of expenses) {
        const r = await fetch(base + '/api/expenses', { method: 'POST', headers: auth, body: JSON.stringify(expense) });
        const data = await r.json();
      if (!r.ok) throw new Error('Add expense failed: ' + JSON.stringify(data));
    }
    });

    // Test 5: Get Expenses
    test('Get Expenses', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}` };
      const r = await fetch(base + '/api/expenses', { headers: auth });
      const data = await r.json();
      if (!r.ok) throw new Error('Get expenses failed: ' + JSON.stringify(data));
      if (!data.expenses || data.expenses.length < 5) throw new Error('Expected at least 5 expenses');
      global.testUser.expenseId = data.expenses[0].id;
    });

    // Test 6: Get Expense By ID
    test('Get Expense By ID', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}` };
      const r = await fetch(base + `/api/expenses/${global.testUser.expenseId}`, { headers: auth });
      const data = await r.json();
      if (!r.ok) throw new Error('Get expense by ID failed: ' + JSON.stringify(data));
      if (!data.expense?.id) throw new Error('Expense payload missing');
    });

    // Test 7: Update Expense
    test('Update Expense', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}`, 'content-type': 'application/json' };
      const r = await fetch(base + `/api/expenses/${global.testUser.expenseId}`, {
        method: 'PUT',
        headers: auth,
        body: JSON.stringify({ description: 'Updated expense description' })
      });
      const data = await r.json();
      if (!r.ok) throw new Error('Update expense failed: ' + JSON.stringify(data));
      if (data.expense?.description !== 'Updated expense description') throw new Error('Expense update not persisted');
    });

    // Test 8: Delete Expense
    test('Delete Expense', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}`, 'content-type': 'application/json' };
      const create = await fetch(base + '/api/expenses', {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ amount: 19.5, description: 'Disposable test expense', mood: 'calm' })
      });
      const created = await create.json();
      if (!create.ok) throw new Error('Could not create disposable expense: ' + JSON.stringify(created));
      const expenseId = created.expense?.id;

      const del = await fetch(base + `/api/expenses/${expenseId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${global.testUser.token}` }
      });
      const delData = await del.json();
      if (!del.ok) throw new Error('Delete expense failed: ' + JSON.stringify(delData));
    });

    // Test 9: Expense Summary
    test('Expense Summary', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}` };
      const r = await fetch(base + '/api/expenses/summary', { headers: auth });
      const data = await r.json();
    if (!r.ok) throw new Error('Summary failed: ' + JSON.stringify(data));
      if (data.total <= 0) throw new Error('Expected positive total');
    });

    // Test 10: Create Budget
    test('Create Budget', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}`, 'content-type': 'application/json' };
      const now = new Date();
      const month = `${now.getUTCFullYear()}-${String(now.getUTCMonth()+1).padStart(2,'0')}`;
      global.testUser.month = month;
      
      const budgets = [
        { category: 'Food', limit: 200, month },
        { category: 'Transport', limit: 30, month }
      ];
      for (const budget of budgets) {
        const r = await fetch(base + '/api/budgets', { method: 'POST', headers: auth, body: JSON.stringify(budget) });
        const data = await r.json();
        if (!r.ok) throw new Error('Create budget failed: ' + JSON.stringify(data));
      }
    });

    // Test 11: Get Budgets
    test('Get Budgets', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}` };
      const r = await fetch(base + '/api/budgets', { headers: auth });
      const data = await r.json();
      if (!r.ok) throw new Error('Get budgets failed: ' + JSON.stringify(data));
      if (!Array.isArray(data.budgets) || data.budgets.length < 2) throw new Error('Expected at least 2 budgets');
    });

    // Test 12: Budget Status
    test('Budget Status', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}` };
      const r = await fetch(base + '/api/budgets/status', { headers: auth });
      const data = await r.json();
      if (!r.ok) throw new Error('Budget status failed: ' + JSON.stringify(data));
    });

    // Test 13: Budget Prediction
    test('Budget Prediction', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}` };
      const r = await fetch(base + '/api/budgets/predict', { headers: auth });
      const data = await r.json();
      if (!r.ok) throw new Error('Budget prediction failed: ' + JSON.stringify(data));
      if (typeof data.suggestedBudget !== 'number') throw new Error('Invalid suggestedBudget');
    });

    // Test 14: Analytics Summary
    test('Analytics Summary', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}` };
      const r = await fetch(base + '/api/insights/summary', { headers: auth });
      const data = await r.json();
      if (!r.ok) throw new Error('Analytics summary failed: ' + JSON.stringify(data));
    });

    // Test 15: Analytics Pie Chart
    test('Analytics Pie Chart', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}` };
      const r = await fetch(base + '/api/insights/pie', { headers: auth });
      const data = await r.json();
      if (!r.ok) throw new Error('Analytics pie failed: ' + JSON.stringify(data));
    });

    // Test 16: Analytics Line
    test('Analytics Line', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}` };
      const r = await fetch(base + '/api/insights/line?timeframe=monthly', { headers: auth });
      const data = await r.json();
      if (!r.ok) throw new Error('Analytics line failed: ' + JSON.stringify(data));
      if (!Array.isArray(data.data)) throw new Error('Invalid analytics line payload');
    });

    // Test 17: Rule-Based Insights
    test('Rule-Based Insights', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}` };
      const r = await fetch(base + '/api/insights/ai', { headers: auth });
      const data = await r.json();
      if (!r.ok) throw new Error('Rule-based insights failed: ' + JSON.stringify(data));
    });

    // Test 18: Story Insights
    test('Story Insights', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}` };
      const r = await fetch(base + '/api/insights/story', { headers: auth });
      const data = await r.json();
      if (!r.ok) throw new Error('Story insights failed: ' + JSON.stringify(data));
      if (!data.summary) throw new Error('Story response missing summary');
    });

    // Test 19: Gamification Stats
    test('Gamification Stats', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}` };
      const r = await fetch(base + '/api/gamify/stats', { headers: auth });
      const data = await r.json();
      if (!r.ok) throw new Error('Gamify stats failed: ' + JSON.stringify(data));
    });

    // Test 20: Gamification Achievement Check
    test('Gamification Achievement Check', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}` };
      const r = await fetch(base + '/api/gamify/check-achievements', { method: 'POST', headers: auth });
      const data = await r.json();
      if (!r.ok) throw new Error('Achievement check failed: ' + JSON.stringify(data));
    });

    // Test 21: Gamification Achievements
    test('Gamification Achievements', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}` };
      const r = await fetch(base + '/api/gamify/achievements', { headers: auth });
      const data = await r.json();
      if (!r.ok) throw new Error('Get achievements failed: ' + JSON.stringify(data));
      if (!Array.isArray(data.achievements)) throw new Error('Expected achievements array');
    });

    // Test 22: Mood Analytics
    test('Mood Analytics', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}` };
      const r = await fetch(base + '/api/moods/analytics', { headers: auth });
      const data = await r.json();
      if (!r.ok) throw new Error('Mood analytics failed: ' + JSON.stringify(data));
    });

    // Test 23: Forecast
    test('Forecast', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}`, 'content-type': 'application/json' };
      const forecast = { monthlySaving: 100, months: 6, initialSavings: 50, annualRatePercent: 3 };
      const r = await fetch(base + '/api/forecast', { method: 'POST', headers: auth, body: JSON.stringify(forecast) });
      const data = await r.json();
      if (!r.ok) throw new Error('Forecast failed: ' + JSON.stringify(data));
    });

    // Test 24: Financial Assistant Chat
    test('Financial Assistant Chat', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}`, 'content-type': 'application/json' };
      const r = await fetch(base + '/api/chat', { method: 'POST', headers: auth, body: JSON.stringify({ query: 'What is my biggest spending category this month?' }) });
      const data = await r.json();
      if (!r.ok) throw new Error('Chat failed: ' + JSON.stringify(data));
      if (!data.answer) throw new Error('No answer from financial assistant');
    });

    // Test 25: Chat Sessions Lifecycle
    test('Chat Sessions Lifecycle', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}`, 'content-type': 'application/json' };
      const create = await fetch(base + '/api/chat/sessions', {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ title: 'Budget Planning Session' })
      });
      const created = await create.json();
      if (!create.ok) throw new Error('Chat session creation failed: ' + JSON.stringify(created));
      const sessionId = created.session?.id;
      if (!sessionId) throw new Error('Session id missing');
      global.testUser.chatSessionId = sessionId;

      const list = await fetch(base + '/api/chat/sessions', { headers: { Authorization: `Bearer ${global.testUser.token}` } });
      const listData = await list.json();
      if (!list.ok || !Array.isArray(listData.sessions)) throw new Error('Chat session list failed');

      const post = await fetch(base + `/api/chat/sessions/${sessionId}/messages`, {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ content: 'How can I improve my savings rate?' })
      });
      const postData = await post.json();
      if (!post.ok) throw new Error('Chat message post failed: ' + JSON.stringify(postData));

      const get = await fetch(base + `/api/chat/sessions/${sessionId}`, { headers: { Authorization: `Bearer ${global.testUser.token}` } });
      const getData = await get.json();
      if (!get.ok || !Array.isArray(getData.messages)) throw new Error('Get chat session failed');

      const patch = await fetch(base + `/api/chat/sessions/${sessionId}`, {
        method: 'PATCH',
        headers: auth,
        body: JSON.stringify({ title: 'Updated Session', status: 'archived' })
      });
      const patchData = await patch.json();
      if (!patch.ok) throw new Error('Patch chat session failed: ' + JSON.stringify(patchData));

      const remove = await fetch(base + `/api/chat/sessions/${sessionId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${global.testUser.token}` }
      });
      if (remove.status !== 204) throw new Error('Delete chat session failed');
    });

    // Test 26: Notifications Flow
    test('Notifications Flow', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}`, 'content-type': 'application/json' };
      const check = await fetch(base + '/api/notifications/check-budget-alerts', { method: 'POST', headers: auth });
      const checkData = await check.json();
      if (!check.ok) throw new Error('Check budget alerts failed: ' + JSON.stringify(checkData));

      const list = await fetch(base + '/api/notifications', { headers: { Authorization: `Bearer ${global.testUser.token}` } });
      const listData = await list.json();
      if (!list.ok || !Array.isArray(listData.notifications)) throw new Error('Get notifications failed');
      if (listData.notifications.length > 0) {
        const notificationId = listData.notifications[0].id;
        const mark = await fetch(base + `/api/notifications/${notificationId}/read`, {
          method: 'PUT',
          headers: { Authorization: `Bearer ${global.testUser.token}` }
        });
        const markData = await mark.json();
        if (!mark.ok) throw new Error('Mark notification read failed: ' + JSON.stringify(markData));
      }
    });

    // Test 27: Savings Goal Full Lifecycle
    test('Savings Goal Full Lifecycle', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}`, 'content-type': 'application/json' };
      const create = await fetch(base + '/api/goals', {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({
          title: 'Emergency Fund',
          targetAmount: 1000,
          currentAmount: 100
        })
      });
      const createdGoal = await create.json();
      if (!create.ok) throw new Error('Goal creation failed: ' + JSON.stringify(createdGoal));
      const goalId = createdGoal.goal?.id;
      if (!goalId) throw new Error('Goal id missing');

      const list = await fetch(base + '/api/goals', { headers: { Authorization: `Bearer ${global.testUser.token}` } });
      const listData = await list.json();
      if (!list.ok || !Array.isArray(listData.goals)) throw new Error('Goal listing failed');

      const get = await fetch(base + `/api/goals/${goalId}`, { headers: { Authorization: `Bearer ${global.testUser.token}` } });
      const getData = await get.json();
      if (!get.ok) throw new Error('Get goal failed: ' + JSON.stringify(getData));

      const update = await fetch(base + `/api/goals/${goalId}`, {
        method: 'PATCH',
        headers: auth,
        body: JSON.stringify({ notes: 'Priority goal for this quarter', status: 'active' })
      });
      const updateData = await update.json();
      if (!update.ok) throw new Error('Update goal failed: ' + JSON.stringify(updateData));

      const contribute = await fetch(base + `/api/goals/${goalId}/contribute`, {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ amount: 150 })
      });
      const contributionResult = await contribute.json();
      if (!contribute.ok) throw new Error('Goal contribution failed: ' + JSON.stringify(contributionResult));

      const summary = await fetch(base + '/api/goals/summary', { headers: { Authorization: `Bearer ${global.testUser.token}` } });
      const summaryData = await summary.json();
      if (!summary.ok) throw new Error('Goal summary failed: ' + JSON.stringify(summaryData));
      if (typeof summaryData.totalGoals !== 'number') throw new Error('Invalid goal summary response');

      const remove = await fetch(base + `/api/goals/${goalId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${global.testUser.token}` }
      });
      if (remove.status !== 204) throw new Error('Delete goal failed');
    });

    // Test 28: Recurring Expenses Lifecycle
    test('Recurring Expenses Lifecycle', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}`, 'content-type': 'application/json' };
      const startDate = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
      const create = await fetch(base + '/api/recurring', {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({
          amount: 8.5,
          category: 'Food',
          description: 'Daily coffee recurring',
          cadence: 'daily',
          startDate
        })
      });
      const createData = await create.json();
      if (!create.ok) throw new Error('Create recurring failed: ' + JSON.stringify(createData));
      const recurringId = createData.recurring?.id;
      if (!recurringId) throw new Error('Recurring id missing');

      const list = await fetch(base + '/api/recurring', { headers: { Authorization: `Bearer ${global.testUser.token}` } });
      const listData = await list.json();
      if (!list.ok || !Array.isArray(listData.recurring)) throw new Error('List recurring failed');

      const get = await fetch(base + `/api/recurring/${recurringId}`, { headers: { Authorization: `Bearer ${global.testUser.token}` } });
      const getData = await get.json();
      if (!get.ok) throw new Error('Get recurring failed: ' + JSON.stringify(getData));

      const processDue = await fetch(base + '/api/recurring/process-due', {
        method: 'POST',
        headers: { Authorization: `Bearer ${global.testUser.token}` }
      });
      const processData = await processDue.json();
      if (!processDue.ok) throw new Error('Process recurring failed: ' + JSON.stringify(processData));

      const update = await fetch(base + `/api/recurring/${recurringId}`, {
        method: 'PATCH',
        headers: auth,
        body: JSON.stringify({ isActive: false })
      });
      const updateData = await update.json();
      if (!update.ok) throw new Error('Update recurring failed: ' + JSON.stringify(updateData));

      const remove = await fetch(base + `/api/recurring/${recurringId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${global.testUser.token}` }
      });
      if (remove.status !== 204) throw new Error('Delete recurring failed');
    });

    // Test 29: Data Export JSON/CSV
    test('Data Export JSON/CSV', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}` };

      const jsonExport = await fetch(base + '/api/exports/me?format=json', { headers: auth });
      const jsonData = await jsonExport.json();
      if (!jsonExport.ok) throw new Error('JSON export failed: ' + JSON.stringify(jsonData));
      if (!jsonData.user || !jsonData.stats) throw new Error('JSON export missing payload');

      const csvExport = await fetch(base + '/api/exports/me?format=csv', { headers: auth });
      const csvData = await csvExport.text();
      if (!csvExport.ok) throw new Error('CSV export failed');
      if (!csvData.includes('Expenses')) throw new Error('CSV export missing sections');
    });

    // Test 30: Readiness Endpoint
    test('Readiness Endpoint', async () => {
      const r = await fetch(base + '/ready');
      const data = await r.json();
      if (!r.ok || data.status !== 'ready') throw new Error('Readiness check failed');
    });

    // Test 31: Financial Health Score
    test('Financial Health Score', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}` };
      const r = await fetch(base + '/api/insights/health', { headers: auth });
      const data = await r.json();
      if (!r.ok) throw new Error('Health score failed: ' + JSON.stringify(data));
      if (typeof data.score !== 'number') throw new Error('Invalid health score response');
    });

    // Test 32: Spending Anomalies
    test('Spending Anomalies', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}` };
      const r = await fetch(base + '/api/insights/anomalies', { headers: auth });
      const data = await r.json();
      if (!r.ok) throw new Error('Anomaly detection failed: ' + JSON.stringify(data));
      if (!Array.isArray(data.anomalies)) throw new Error('Expected anomalies array');
    });

    // Test 33: Logout
    test('Logout', async () => {
      const r = await fetch(base + '/api/auth/logout', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refreshToken: global.testUser.refreshToken })
      });
      const data = await r.json();
      if (!r.ok) throw new Error('Logout failed: ' + JSON.stringify(data));
    });

    // Test 20: Security - Invalid Token
    test('Security - Invalid Token', async () => {
      const auth = { Authorization: 'Bearer invalid_token' };
      const r = await fetch(base + '/api/expenses', { headers: auth });
      if (r.ok) throw new Error('Should have rejected invalid token');
    });

    // Test 21: Security - No Token
    test('Security - No Token', async () => {
      const r = await fetch(base + '/api/expenses');
      if (r.ok) throw new Error('Should have rejected request without token');
    });

    // Test 22: Input Validation - Invalid Amount
    test('Input Validation - Invalid Amount', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}`, 'content-type': 'application/json' };
      const r = await fetch(base + '/api/expenses', { method: 'POST', headers: auth, body: JSON.stringify({ amount: -10, description: 'Invalid amount' }) });
      if (r.ok) throw new Error('Should have rejected negative amount');
    });

    // Test 23: Rate Limiting
    test('Rate Limiting', async () => {
      const promises = [];
      for (let i = 0; i < 15; i++) {
        promises.push(fetch(base + '/api/chat', { 
          method: 'POST', 
          headers: { Authorization: `Bearer ${global.testUser.token}`, 'content-type': 'application/json' },
          body: JSON.stringify({ query: `Test query ${i}` })
        }));
      }
      
      const results = await Promise.all(promises);
      const rateLimited = results.some(r => r.status === 429);
      if (!rateLimited) throw new Error('Rate limiting not working');
    });

    // Test 24: Database Connection
    test('Database Connection', async () => {
      const auth = { Authorization: `Bearer ${global.testUser.token}` };
      const r = await fetch(base + '/api/expenses/summary', { headers: auth });
      const data = await r.json();
      if (!r.ok) throw new Error('Database connection failed');
    });

    await runTests();

    // Final Results
    console.log('\n📊 Test Results:');
    console.log(`✅ Passed: ${testResults.passed}`);
    console.log(`❌ Failed: ${testResults.failed}`);
    console.log(`📈 Success Rate: ${((testResults.passed / (testResults.passed + testResults.failed)) * 100).toFixed(1)}%`);

    if (testResults.failed === 0) {
      console.log('\n🎉 All tests passed! Trackella API is working perfectly!');
    } else {
      console.log('\n⚠️  Some tests failed. Please check the implementation.');
      process.exitCode = 1;
    }

  } catch (e) {
    console.error('💥 Smoke test failed:', e);
    process.exitCode = 1;
  } finally {
    server.kill('SIGINT');
  }
}

run();
