export class User {
  constructor(data) {
    this.id = data.id;
    this.email = data.email;
    this.username = data.username;
    this.xp = data.xp || 0;
    this.level = data.level || 1;
    this.createdAt = data.created_at;
    this.updatedAt = data.updated_at;
  }

  // Serialize for API responses (excludes sensitive data)
  toJSON() {
    return {
      id: this.id,
      email: this.email,
      username: this.username,
      xp: this.xp,
      level: this.level,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt
    };
  }

  // Serialize for public display (minimal data)
  toPublicJSON() {
    return {
      id: this.id,
      username: this.username,
      level: this.level
    };
  }

  // Serialize for AI chat (includes all relevant data)
  toAIJSON() {
    return {
      id: this.id,
      email: this.email,
      username: this.username,
      xp: this.xp,
      level: this.level,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt
    };
  }

  // Calculate level from XP
  calculateLevel() {
    return Math.max(1, Math.floor(this.xp / 100));
  }

  // Add XP and update level
  addXP(points) {
    this.xp += points;
    this.level = this.calculateLevel();
    return this;
  }
}
