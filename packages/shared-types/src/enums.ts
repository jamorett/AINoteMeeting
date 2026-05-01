// ======================================
// Meeting Intelligence — Shared Enums
// ======================================

export enum UserRole {
  OWNER = 'owner',
  ADMIN = 'admin',
  MEMBER = 'member',
  VIEWER = 'viewer',
}

export enum MeetingChannel {
  IN_PERSON = 'in_person',
  VIRTUAL = 'virtual',
  HYBRID = 'hybrid',
}

export enum LanguageHint {
  EN = 'en',
  ES = 'es',
  MIXED = 'mixed',
}

export enum ProcessingMode {
  CLOUD = 'cloud',
  LOCAL = 'local',
  HYBRID = 'hybrid',
}

export enum TranscriptStatus {
  PENDING = 'pending',
  PROCESSING = 'processing',
  COMPLETED = 'completed',
  FAILED = 'failed',
}

export enum NotesStatus {
  PENDING = 'pending',
  PROCESSING = 'processing',
  COMPLETED = 'completed',
  FAILED = 'failed',
}

export enum ConsentStatus {
  NOT_REQUIRED = 'not_required',
  PENDING = 'pending',
  GRANTED = 'granted',
  DENIED = 'denied',
  PARTIAL = 'partial',
}

export enum JobType {
  TRANSCRIPTION = 'transcription',
  EXTRACTION = 'extraction',
  EMBEDDING = 'embedding',
  EXPORT = 'export',
  RETENTION_CLEANUP = 'retention_cleanup',
}

export enum JobStatus {
  QUEUED = 'queued',
  PROCESSING = 'processing',
  COMPLETED = 'completed',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
}

export enum ActionItemStatus {
  OPEN = 'open',
  IN_PROGRESS = 'in_progress',
  DONE = 'done',
  CANCELLED = 'cancelled',
}

export enum ActionItemPriority {
  LOW = 'low',
  MEDIUM = 'medium',
  HIGH = 'high',
  CRITICAL = 'critical',
}

export enum RiskSeverity {
  LOW = 'low',
  MEDIUM = 'medium',
  HIGH = 'high',
  CRITICAL = 'critical',
}

export enum ChatRole {
  USER = 'user',
  ASSISTANT = 'assistant',
  SYSTEM = 'system',
}

export enum ChatScope {
  MEETING = 'meeting',
  ORGANIZATION = 'organization',
}

export enum ExportType {
  CODA = 'coda',
  NOTION = 'notion',
  CSV = 'csv',
  EMAIL = 'email',
}

export enum SyncStatus {
  PENDING = 'pending',
  SYNCED = 'synced',
  FAILED = 'failed',
  OUTDATED = 'outdated',
}

export enum ConsentMethod {
  VERBAL = 'verbal',
  WRITTEN = 'written',
  IN_APP = 'in_app',
  EXTERNAL = 'external',
}

export enum DeviceType {
  PHONE = 'phone',
  TABLET = 'tablet',
  RECORDER = 'recorder',
  DESKTOP = 'desktop',
}

export enum AuditAction {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  VIEW = 'view',
  EXPORT = 'export',
  DOWNLOAD = 'download',
  LOGIN = 'login',
  LOGOUT = 'logout',
}

export enum FeedbackTargetType {
  TRANSCRIPT = 'transcript',
  SUMMARY = 'summary',
  DECISION = 'decision',
  ACTION_ITEM = 'action_item',
  RISK = 'risk',
  CHAT_ANSWER = 'chat_answer',
}

export enum ChunkType {
  TRANSCRIPT_SEGMENT = 'transcript_segment',
  SUMMARY = 'summary',
  DECISION = 'decision',
  ACTION_ITEM = 'action_item',
  RISK = 'risk',
  TOPIC = 'topic',
}
