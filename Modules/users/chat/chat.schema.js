const mongoose = require('mongoose');

const reactionSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true },
    emoji: { type: String, required: true },
  },
  { _id: false }
);

const pollOptionSchema = new mongoose.Schema(
  {
    text: { type: String, required: true, trim: true },
    votes: { type: [String], default: [] },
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
    admins: {
      type: [String],
      default: [],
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
    favouritedBy: {
      type: [String],
      default: [],
    },
    mutedBy: {
      type: [String],
      default: [],
    },
    muteUntil: {
      type: Map,
      of: Date,
      default: {},
    },
    archivedBy: {
      type: [String],
      default: [],
    },
    blockedBy: {
      type: [String],
      default: [],
    },
    disappearMode: {
      type: String,
      enum: ['off', '24h', '7d'],
      default: 'off',
    },
    themeColor: {
      type: String,
      default: '#2563EB',
    },
    wallpaper: {
      type: String,
      default: 'default',
    },
    fontSize: {
      type: Number,
      default: 14,
    },
    drafts: {
      type: Map,
      of: String,
      default: {},
    },
    clearedAt: {
      type: Map,
      of: Date,
      default: {},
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
      enum: [
        'text',
        'image',
        'video',
        'audio',
        'document',
        'poll',
        'location',
        'post',
        'profile',
        'gif',
        'sticker',
        'call',
      ],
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
    mediaDuration: {
      type: Number,
      default: 0,
    },
    waveform: {
      type: [Number],
      default: [],
    },
    fileName: {
      type: String,
      default: '',
    },
    fileSize: {
      type: Number,
      default: 0,
    },
    isViewOnce: {
      type: Boolean,
      default: false,
    },
    viewedBy: {
      type: [String],
      default: [],
    },
    replyTo: {
      messageId: { type: String, default: '' },
      senderId: { type: String, default: '' },
      text: { type: String, default: '' },
    },
    forwardedFrom: {
      type: String,
      default: '',
    },
    reactions: {
      type: [reactionSchema],
      default: [],
    },
    starredBy: {
      type: [String],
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
    deletedFor: {
      type: [String],
      default: [],
    },
    poll: {
      question: { type: String, default: '' },
      options: { type: [pollOptionSchema], default: [] },
    },
    location: {
      label: { type: String, default: '' },
      latitude: { type: Number, default: 0 },
      longitude: { type: Number, default: 0 },
      isLive: { type: Boolean, default: false },
      expiresAt: { type: Date, default: null },
    },
    linkPreview: {
      url: { type: String, default: '' },
      title: { type: String, default: '' },
      domain: { type: String, default: '' },
    },
    sharedEntity: {
      entityType: { type: String, default: '' },
      entityId: { type: String, default: '' },
      title: { type: String, default: '' },
      subtitle: { type: String, default: '' },
      image: { type: String, default: '' },
    },
    isEdited: {
      type: Boolean,
      default: false,
    },
    isDeleted: {
      type: Boolean,
      default: false,
    },
    expiresAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

messageSchema.index({ conversationId: 1, createdAt: -1 });
messageSchema.index({ starredBy: 1, createdAt: -1 });

const userNoteSchema = new mongoose.Schema(
  {
    noteId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    userId: {
      type: String,
      required: true,
      index: true,
    },
    text: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    emoji: {
      type: String,
      default: '',
    },
    expiresAt: {
      type: Date,
      required: true,
      index: { expires: 0 },
    },
  },
  { timestamps: true }
);

const callHistorySchema = new mongoose.Schema(
  {
    callId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    conversationId: {
      type: String,
      default: '',
      index: true,
    },
    callerId: {
      type: String,
      required: true,
      index: true,
    },
    receiverId: {
      type: String,
      required: true,
      index: true,
    },
    callType: {
      type: String,
      enum: ['audio', 'video'],
      default: 'audio',
    },
    status: {
      type: String,
      enum: ['completed', 'missed', 'rejected'],
      default: 'completed',
    },
    durationSec: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true }
);

const Conversation =
  mongoose.models.Conversation ||
  mongoose.model('Conversation', conversationSchema);
const Message =
  mongoose.models.Message || mongoose.model('Message', messageSchema);
const UserNote =
  mongoose.models.UserNote || mongoose.model('UserNote', userNoteSchema);
const CallHistory =
  mongoose.models.CallHistory ||
  mongoose.model('CallHistory', callHistorySchema);

module.exports = {
  Conversation,
  Message,
  UserNote,
  CallHistory,
};
