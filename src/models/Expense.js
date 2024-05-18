export class Expense {
  constructor(data) {
    this.id = data.id;
    this.userId = data.user_id;
    this.amount = parseFloat(data.amount);
    this.category = data.category;
    this.description = data.description || '';
    this.date = new Date(data.date);
    this.mood = data.mood;
    this.createdAt = data.created_at;
    this.updatedAt = data.updated_at;
  }

  // Serialize for API responses
  toJSON() {
    return {
      id: this.id,
      userId: this.userId,
      amount: this.amount,
      category: this.category,
      description: this.description,
      date: this.date.toISOString(),
      mood: this.mood,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt
    };
  }

  // Serialize for AI chat (includes all data for analysis)
  toAIJSON() {
    return {
      id: this.id,
      amount: this.amount,
      category: this.category,
      description: this.description,
      date: this.date.toISOString(),
      mood: this.mood,
      dayOfWeek: this.date.toLocaleDateString('en-US', { weekday: 'long' }),
      month: this.date.getMonth() + 1,
      year: this.date.getFullYear()
    };
  }

  // Check if expense is from weekend
  isWeekend() {
    const day = this.date.getDay();
    return day === 0 || day === 6; // Sunday or Saturday
  }

  // Get spending pattern
  getSpendingPattern() {
    const hour = this.date.getHours();
    if (hour >= 6 && hour < 12) return 'morning';
    if (hour >= 12 && hour < 18) return 'afternoon';
    if (hour >= 18 && hour < 22) return 'evening';
    return 'night';
  }
}
