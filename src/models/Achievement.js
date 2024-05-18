export class Achievement {
  constructor(data) {
    this.id = data.id;
    this.userId = data.user_id;
    this.badge = data.badge;
    this.description = data.description;
    this.earnedAt = data.earned_at;
  }

  // Serialize for API responses
  toJSON() {
    return {
      id: this.id,
      userId: this.userId,
      badge: this.badge,
      description: this.description,
      earnedAt: this.earnedAt
    };
  }

  // Serialize for AI chat
  toAIJSON() {
    return {
      badge: this.badge,
      description: this.description,
      earnedAt: this.earnedAt
    };
  }

  // Get achievement rarity
  getRarity() {
    const rareAchievements = ['Budget Master', 'Consistency Streak', 'Saver'];
    return rareAchievements.includes(this.badge) ? 'rare' : 'common';
  }
}
