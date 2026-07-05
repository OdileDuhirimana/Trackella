import swaggerJsdoc from 'swagger-jsdoc';
import swaggerUi from 'swagger-ui-express';

const defaultServerUrl = process.env.NODE_ENV === 'production'
  ? 'https://api.trackella.com'
  : 'http://localhost:3000';

const options = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'Trackella API',
      version: '1.0.0',
      description: 'A comprehensive personal finance management API with rule-based financial insights, budget tracking, and expense management. The "financial assistant" chat feature uses deterministic keyword matching against your own data, not a machine-learned or generative model — see docs/ARCHITECTURE.md for details.',
      contact: {
        name: 'Trackella Support',
        email: 'support@trackella.com',
        url: 'https://trackella.com'
      },
      license: {
        name: 'MIT',
        url: 'https://opensource.org/licenses/MIT'
      }
    },
    servers: [
      {
        url: process.env.API_BASE_URL || defaultServerUrl,
        description: process.env.NODE_ENV === 'production' 
          ? 'Production server' 
          : 'Development server'
      }
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'JWT Authorization header using the Bearer scheme. Example: "Authorization: Bearer {token}"'
        }
      },
      schemas: {
        User: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
              format: 'uuid',
              description: 'Unique user identifier'
            },
            email: {
              type: 'string',
              format: 'email',
              description: 'User email address'
            },
            username: {
              type: 'string',
              description: 'User display name'
            },
            xp: {
              type: 'integer',
              description: 'User experience points'
            },
            level: {
              type: 'integer',
              description: 'User level'
            },
            createdAt: {
              type: 'string',
              format: 'date-time',
              description: 'Account creation timestamp'
            }
          }
        },
        Expense: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
              format: 'uuid',
              description: 'Unique expense identifier'
            },
            userId: {
              type: 'string',
              format: 'uuid',
              description: 'User who created the expense'
            },
            amount: {
              type: 'number',
              format: 'float',
              minimum: 0.01,
              maximum: 999999.99,
              description: 'Expense amount in dollars'
            },
            category: {
              type: 'string',
              enum: ['Food', 'Transport', 'Entertainment', 'Housing', 'Health', 'Shopping', 'Other'],
              description: 'Expense category'
            },
            description: {
              type: 'string',
              description: 'Expense description'
            },
            date: {
              type: 'string',
              format: 'date-time',
              description: 'Expense date'
            },
            mood: {
              type: 'string',
              enum: ['happy', 'sad', 'stressed', 'excited', 'bored', 'anxious', 'calm', 'frustrated'],
              description: 'User mood when making the expense'
            },
            createdAt: {
              type: 'string',
              format: 'date-time',
              description: 'Expense creation timestamp'
            }
          }
        },
        Budget: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
              format: 'uuid',
              description: 'Unique budget identifier'
            },
            userId: {
              type: 'string',
              format: 'uuid',
              description: 'User who created the budget'
            },
            category: {
              type: 'string',
              enum: ['Food', 'Transport', 'Entertainment', 'Housing', 'Health', 'Shopping', 'Other'],
              description: 'Budget category'
            },
            limit: {
              type: 'number',
              format: 'float',
              minimum: 1,
              maximum: 999999.99,
              description: 'Budget limit amount'
            },
            month: {
              type: 'string',
              pattern: '^\\d{4}-\\d{2}$',
              description: 'Budget month in YYYY-MM format'
            },
            createdAt: {
              type: 'string',
              format: 'date-time',
              description: 'Budget creation timestamp'
            }
          }
        },
        Achievement: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
              format: 'uuid',
              description: 'Unique achievement identifier'
            },
            userId: {
              type: 'string',
              format: 'uuid',
              description: 'User who earned the achievement'
            },
            badge: {
              type: 'string',
              description: 'Achievement badge name'
            },
            description: {
              type: 'string',
              description: 'Achievement description'
            },
            earnedAt: {
              type: 'string',
              format: 'date-time',
              description: 'Achievement earned timestamp'
            }
          }
        },
        Notification: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
              format: 'uuid',
              description: 'Unique notification identifier'
            },
            userId: {
              type: 'string',
              format: 'uuid',
              description: 'User who received the notification'
            },
            type: {
              type: 'string',
              description: 'Notification type'
            },
            title: {
              type: 'string',
              description: 'Notification title'
            },
            message: {
              type: 'string',
              description: 'Notification message'
            },
            data: {
              type: 'object',
              description: 'Additional notification data'
            },
            read: {
              type: 'boolean',
              description: 'Whether the notification has been read'
            },
            createdAt: {
              type: 'string',
              format: 'date-time',
              description: 'Notification creation timestamp'
            }
          }
        },
        SavingsGoal: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
              format: 'uuid',
              description: 'Unique savings goal identifier'
            },
            userId: {
              type: 'string',
              format: 'uuid',
              description: 'Goal owner user ID'
            },
            title: {
              type: 'string',
              description: 'Savings goal title'
            },
            targetAmount: {
              type: 'number',
              format: 'float',
              description: 'Target amount to reach'
            },
            currentAmount: {
              type: 'number',
              format: 'float',
              description: 'Current saved amount'
            },
            progressPercent: {
              type: 'number',
              format: 'float',
              description: 'Goal completion percentage'
            },
            targetDate: {
              type: 'string',
              format: 'date',
              nullable: true,
              description: 'Optional goal completion target date'
            },
            status: {
              type: 'string',
              enum: ['active', 'completed', 'paused'],
              description: 'Current goal status'
            },
            notes: {
              type: 'string',
              nullable: true,
              description: 'Optional notes for this goal'
            },
            createdAt: {
              type: 'string',
              format: 'date-time'
            },
            updatedAt: {
              type: 'string',
              format: 'date-time'
            }
          }
        },
        RecurringExpense: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            userId: { type: 'string', format: 'uuid' },
            amount: { type: 'number', format: 'float' },
            category: { type: 'string' },
            description: { type: 'string' },
            mood: { type: 'string', nullable: true },
            cadence: { type: 'string', enum: ['daily', 'weekly', 'monthly'] },
            startDate: { type: 'string', format: 'date' },
            endDate: { type: 'string', format: 'date', nullable: true },
            isActive: { type: 'boolean' },
            lastGeneratedAt: { type: 'string', format: 'date', nullable: true },
            nextDueDate: { type: 'string', format: 'date', nullable: true }
          }
        },
        Error: {
          type: 'object',
          properties: {
            error: {
              type: 'string',
              description: 'Error message'
            },
            details: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  field: {
                    type: 'string',
                    description: 'Field name that caused the error'
                  },
                  message: {
                    type: 'string',
                    description: 'Validation error message'
                  },
                  value: {
                    type: 'string',
                    description: 'Value that caused the error'
                  }
                }
              },
              description: 'Detailed validation errors'
            }
          }
        },
        Success: {
          type: 'object',
          properties: {
            message: {
              type: 'string',
              description: 'Success message'
            }
          }
        }
      },
      responses: {
        UnauthorizedError: {
          description: 'Authentication information is missing or invalid',
          content: {
            'application/json': {
              schema: {
                $ref: '#/components/schemas/Error'
              },
              example: {
                error: 'Invalid or expired token'
              }
            }
          }
        },
        ValidationError: {
          description: 'Validation failed',
          content: {
            'application/json': {
              schema: {
                $ref: '#/components/schemas/Error'
              },
              example: {
                error: 'Validation failed',
                details: [
                  {
                    field: 'email',
                    message: 'Please provide a valid email address',
                    value: 'invalid-email'
                  }
                ]
              }
            }
          }
        },
        NotFoundError: {
          description: 'Resource not found',
          content: {
            'application/json': {
              schema: {
                $ref: '#/components/schemas/Error'
              },
              example: {
                error: 'Resource not found'
              }
            }
          }
        },
        RateLimitError: {
          description: 'Rate limit exceeded',
          content: {
            'application/json': {
              schema: {
                $ref: '#/components/schemas/Error'
              },
              example: {
                error: 'Too many requests, please try again later',
                retryAfter: 900
              }
            }
          }
        }
      }
    },
    security: [
      {
        bearerAuth: []
      }
    ]
  },
  apis: [
    './src/routes/*.js',
    './src/controllers/*.js',
    './src/app.js'
  ]
};

const specs = swaggerJsdoc(options);

export { specs, swaggerUi };
export default specs;
