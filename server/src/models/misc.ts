import { Schema, model } from 'mongoose';
import { jsonShape } from './_plugins.js';

const ref = (name: string) => ({ type: Schema.Types.ObjectId, ref: name });

// ---------------------------------------------------------------- reviews
const reviewSchema = new Schema(
  {
    product: { ...ref('Product'), required: true },
    user: { ...ref('User'), required: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, maxlength: 2000 },
    verifiedPurchase: { type: Boolean, default: false },
    // Seeded starter review (not from a customer). Kept out of rating markup.
    starter: { type: Boolean, default: false },
  },
  { timestamps: true },
);
reviewSchema.index({ product: 1, user: 1 }, { unique: true });
reviewSchema.index({ product: 1, createdAt: -1 });
reviewSchema.index({ user: 1, createdAt: -1 });
reviewSchema.index({ createdAt: -1 });
jsonShape(reviewSchema);
export const Review = model('Review', reviewSchema);

// ---------------------------------------------------------- notifications
const notificationSchema = new Schema(
  {
    user: { ...ref('User'), required: true },
    title: { type: String, maxlength: 200 },
    message: { type: String, maxlength: 4000 },
    type: { type: String, maxlength: 50 },
    read: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
notificationSchema.index({ user: 1, read: 1, createdAt: -1 });
notificationSchema.index({ user: 1, createdAt: -1 });
jsonShape(notificationSchema);
export const Notification = model('Notification', notificationSchema);

// ------------------------------------------------------- contact messages
const contactMessageSchema = new Schema(
  {
    user: ref('User'),
    name: { type: String, required: true, maxlength: 120 },
    email: { type: String, required: true, maxlength: 120 },
    phone: { type: String, maxlength: 20 },
    subject: { type: String, maxlength: 200 },
    message: { type: String, required: true, maxlength: 5000 },
    read: { type: Boolean, default: false },
    replied: { type: Boolean, default: false },
    replyMessage: { type: String, maxlength: 5000 },
    repliedAt: Date,
  },
  { timestamps: true },
);
contactMessageSchema.index({ createdAt: -1 });
contactMessageSchema.index({ read: 1 });
jsonShape(contactMessageSchema);
export const ContactMessage = model('ContactMessage', contactMessageSchema);

// ------------------------------------------------------ training sessions
export const TRAINING_STATUSES = ['pending', 'confirmed', 'completed'] as const;
const trainingSessionSchema = new Schema(
  {
    user: ref('User'),
    name: { type: String, required: true, maxlength: 120 },
    email: { type: String, required: true, maxlength: 120 },
    phone: { type: String, required: true, maxlength: 20 },
    sessionType: { type: String, maxlength: 50 },
    preferredDate: Date,
    preferredTime: { type: String, maxlength: 20 },
    message: { type: String, maxlength: 5000 },
    status: { type: String, enum: TRAINING_STATUSES, default: 'pending' },
  },
  { timestamps: true },
);
trainingSessionSchema.index({ status: 1, createdAt: -1 });
trainingSessionSchema.index({ user: 1 });
jsonShape(trainingSessionSchema);
export const TrainingSession = model('TrainingSession', trainingSessionSchema);

// ----------------------------------------------------- disease detections
const diseaseDetectionSchema = new Schema(
  {
    user: ref('User'),
    cropType: { type: String, maxlength: 50 },
    symptoms: { type: String, maxlength: 5000 },
    diagnosis: { type: String, maxlength: 200 },
    treatment: { type: String, maxlength: 5000 },
    confidence: Number,
    image: { type: String, maxlength: 500 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
diseaseDetectionSchema.index({ user: 1, createdAt: -1 });
jsonShape(diseaseDetectionSchema);
export const DiseaseDetection = model('DiseaseDetection', diseaseDetectionSchema);

// ------------------------------------------------------------ site content
const siteContentSchema = new Schema(
  {
    key: { type: String, required: true, maxlength: 80 },
    value: { type: String, default: null },
  },
  { timestamps: true },
);
siteContentSchema.index({ key: 1 }, { unique: true });
jsonShape(siteContentSchema);
export const SiteContent = model('SiteContent', siteContentSchema);

// --------------------------------------------------------------- blog posts
const blogPostSchema = new Schema(
  {
    num: { type: Number, required: true },
    title: { type: String, required: true, maxlength: 200 },
    slug: { type: String, required: true, maxlength: 220 },
    body: { type: String, default: '' },
    image: { type: String, maxlength: 500 },
    published: { type: Boolean, default: true },
    author: ref('User'),
  },
  { timestamps: true },
);
blogPostSchema.index({ num: 1 }, { unique: true });
blogPostSchema.index({ slug: 1 }, { unique: true });
blogPostSchema.index({ published: 1, createdAt: -1 });
jsonShape(blogPostSchema);
export const BlogPost = model('BlogPost', blogPostSchema);

// ------------------------------------------------------------ error reports
const errorReportSchema = new Schema(
  {
    reference: { type: String, required: true },
    path: { type: String, maxlength: 300 },
    method: { type: String, maxlength: 10 },
    errorType: { type: String, maxlength: 120 },
    detail: { type: String, maxlength: 8000 },
    source: { type: String, enum: ['server', 'client'], default: 'server' },
    user: ref('User'),
    userNote: { type: String, maxlength: 1000 },
    status: { type: String, enum: ['open', 'resolved'], default: 'open' },
    resolvedAt: Date,
    resolvedBy: ref('User'),
  },
  { timestamps: true },
);
errorReportSchema.index({ reference: 1 }, { unique: true });
errorReportSchema.index({ status: 1, createdAt: -1 });
errorReportSchema.index({ user: 1, status: 1 });
jsonShape(errorReportSchema);
export const ErrorReport = model('ErrorReport', errorReportSchema);

// -------------------------------------------------- password reset requests
const passwordResetRequestSchema = new Schema(
  {
    user: ref('User'),
    identifier: { type: String, maxlength: 120 },
    contactPhone: { type: String, maxlength: 20 },
    status: { type: String, enum: ['open', 'handled'], default: 'open' },
    handledAt: Date,
    handledBy: ref('User'),
  },
  { timestamps: true },
);
passwordResetRequestSchema.index({ status: 1, createdAt: -1 });
jsonShape(passwordResetRequestSchema);
export const PasswordResetRequest = model('PasswordResetRequest', passwordResetRequestSchema);

// ------------------------------------------------------------------ counters
/** Atomic sequence numbers for the public ids (products, orders, sales, posts). */
const counterSchema = new Schema({ _id: { type: String, required: true }, seq: { type: Number, default: 0 } });
export const Counter = model('Counter', counterSchema);

// ------------------------------------------------------------------ job runs
/** One row per scheduled job run, keyed so a job can never run twice. */
const jobRunSchema = new Schema(
  { _id: { type: String, required: true }, summary: String, finishedAt: Date },
  { timestamps: { createdAt: true, updatedAt: false } },
);
export const JobRun = model('JobRun', jobRunSchema);
