const mongoose = require('mongoose');

const reactionSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true },
    emoji: { type: String, required: true },
  },
  { _id: false }
);

const conversationSchema = new mongoose.Schema(
  {
    conversationId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    participants: {
      type: [String],
      required: true,
      index: true,
    },
    isGroup: {
      type: Boolean,
      default: false,
    },
    groupName: {
      type: String,
      default: '',
      trim: true,
    },
    groupAvatar: {
      type: String,
      default: '',
    },
    inboxType: {
      type: String,
      enum: ['primary', 'general'],
      default: 'primary',
    },
    isRequest: {
      type: Boolean,
      default: false,
    },
    requestedFor: {
      type: [String],
      default: [],
    },
    lastMessageText: {
      type: String,
      default: '',
    },
    lastMessageSenderId: {
      type: String,
      default: '',
    },
    lastMessageAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    unreadCounts: {
      type: Map,
      of: Number,
      default: {},
    },
    pinnedBy: {
      type: [String],
      default: [],
    },
    mutedBy: {
      type: [String],
      default: [],
    },
    archivedBy: {
      type: [String],
      default: [],
    },
  },
  { timestamps: true }
);

const messageSchema = new mongoose.Schema(
  {
    messageId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    conversationId: {
      type: String,
      required: true,
      index: true,
    },
    senderId: {
      type: String,
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: ['text', 'image', 'call'],
      default: 'text',
    },
    text: {
      type: String,
      default: '',
      trim: true,
    },
    mediaUrl: {
      type: String,
      default: '',
    },
    replyTo: {
      messageId: { type: String, default: '' },
      senderId: { type: String, default: '' },
      text: { type: String, default: '' },
    },
    reactions: {
      type: [reactionSchema],
      default: [],
    },
    deliveredTo: {
      type: [String],
      default: [],
    },
    seenBy: {
      type: [String],
      default: [],
    },
    isEdited: {
      type: Boolean,
      default: false,
    },
    isDeleted: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

messageSchema.index({ conversationId: 1, createdAt: -1 });

const Conversation =
  mongoose.models.Conversation ||
  mongoose.model('Conversation', conversationSchema);
const Message =
  mongoose.models.Message || mongoose.model('Message', messageSchema);

module.exports = {
  Conversation,
  Message,
};
