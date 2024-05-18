export class Budget {
  constructor(data) {
    this.id = data.id;
    this.userId = data.user_id;
    this.category = data.category;
    this.limitAmount = parseFloat(data.limit_amount);
    this.month = data.month;
    this.createdAt = data.created_at;
    this.updatedAt = data.updated_at;
  }

  // Serialize for API responses
  toJSON() {
    return {
      id: this.id,
      userId: this.userId,
      category: this.category,
      limit: this.limitAmount,
      month: this.month,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt
    };
  }

  // Serialize for AI chat
  toAIJSON() {
    return {
      id: this.id,
      category: this.category,
      limit: this.limitAmount,
      month: this.month,
      createdAt: this.createdAt
    };
  }

  // Calculate budget status
  calculateStatus(spentAmount) {
    const percentage = (spentAmount / this.limitAmount) * 100;
    const remaining = this.limitAmount - spentAmount;
    
    let status = 'safe';
    if (percentage >= 100) status = 'exceeded';
    else if (percentage >= 80) status = 'warning';
    else if (percentage >= 60) status = 'caution';

    return {
      spent: spentAmount,
      remaining,
      percentage: Math.round(percentage * 100) / 100,
      status,
      isExceeded: percentage >= 100,
      isWarning: percentage >= 80 && percentage < 100
    };
  }
}
