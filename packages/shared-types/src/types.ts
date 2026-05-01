// ======================================
// Meeting Intelligence — Shared Types
// ======================================

import {
  UserRole,
  MeetingChannel,
  LanguageHint,
  ProcessingMode,
  TranscriptStatus,
  NotesStatus,
  ConsentStatus,
  JobType,
  JobStatus,
  ActionItemStatus,
  ActionItemPriority,
  RiskSeverity,
  ChatRole,
  ChatScope,
  ExportType,
  SyncStatus,
  DeviceType,
  FeedbackTargetType,
  ChunkType,
} from './enums';

// ---- Core entities ----

export interface Organization {
  id: string;
  name: string;
  slug: string;
  industry: string | null;
  timezone: string;
  defaultLanguage: LanguageHint;
  defaultProcessingMode: ProcessingMode;
  retentionDaysRawAudio: number;
  retentionDaysTranscript: number;
  retentionDaysSummary: number;
  createdAt: string;
  updatedAt: string;
}

export interface User {
  id: string;
  orgId: string;
  fullName: string;
  email: string;
  role: UserRole;
  locale: string;
  createdAt: string;
  updatedAt: string;
}

export interface Meeting {
  id: string;
  orgId: string;
  createdByUserId: string;
  title: string;
  channel: MeetingChannel;
  languageHint: LanguageHint;
  processingMode: ProcessingMode;
  locationName: string | null;
  virtualProvider: string | null;
  virtualJoinLink: string | null;
  plannedStartAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  consentStatus: ConsentStatus;
  consentNotes: string | null;
  recordingAllowed: boolean;
  autoDeleteRawAudio: boolean;
  transcriptStatus: TranscriptStatus;
  notesStatus: NotesStatus;
  chatEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MeetingParticipant {
  id: string;
  meetingId: string;
  userId: string | null;
  displayName: string;
  externalRef: string | null;
  role: string;
  consentGiven: boolean;
  consentGivenAt: string | null;
  joinedAt: string | null;
  leftAt: string | null;
}

export interface Transcript {
  id: string;
  meetingId: string;
  audioAssetId: string | null;
  engine: string;
  modelName: string;
  languageDetected: string | null;
  confidence: number | null;
  rawText: string;
  normalizedText: string | null;
  wordCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface TranscriptSegment {
  id: string;
  transcriptId: string;
  speakerId: string | null;
  startMs: number;
  endMs: number;
  text: string;
  confidence: number | null;
  isNoise: boolean;
  isOverlappedSpeech: boolean;
}

export interface MeetingNote {
  id: string;
  meetingId: string;
  version: number;
  summary: string;
  executiveSummary: string | null;
  keyTakeaways: string[] | null;
  generatedByJobId: string | null;
  createdAt: string;
}

export interface Decision {
  id: string;
  meetingId: string;
  text: string;
  category: string | null;
  ownerUserId: string | null;
  confidence: number | null;
  sourceStartMs: number | null;
  sourceEndMs: number | null;
  createdAt: string;
}

export interface ActionItem {
  id: string;
  meetingId: string;
  text: string;
  ownerUserId: string | null;
  ownerName: string | null;
  dueDate: string | null;
  priority: ActionItemPriority;
  status: ActionItemStatus;
  confidence: number | null;
  sourceStartMs: number | null;
  sourceEndMs: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface RiskItem {
  id: string;
  meetingId: string;
  text: string;
  category: string | null;
  severity: RiskSeverity;
  probability: string | null;
  mitigation: string | null;
  ownerUserId: string | null;
  status: string;
  sourceStartMs: number | null;
  sourceEndMs: number | null;
  createdAt: string;
}

export interface Topic {
  id: string;
  meetingId: string;
  name: string;
  score: number | null;
  sourceStartMs: number | null;
  sourceEndMs: number | null;
}

export interface ChatThread {
  id: string;
  orgId: string;
  scope: ChatScope;
  meetingId: string | null;
  topic: string | null;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  threadId: string;
  role: ChatRole;
  content: string;
  createdAt: string;
}

export interface ChatAnswer {
  id: string;
  chatMessageId: string;
  answerText: string;
  groundedMeetingIds: string[];
  citationSpanIds: string[];
  confidence: number | null;
  createdAt: string;
}

// ---- API Request/Response types ----

export interface CreateMeetingRequest {
  title: string;
  channel: MeetingChannel;
  languageHint?: LanguageHint;
  processingMode?: ProcessingMode;
  locationName?: string;
  virtualProvider?: string;
  virtualJoinLink?: string;
  plannedStartAt?: string;
  participants?: Array<{
    displayName: string;
    userId?: string;
    role?: string;
  }>;
}

export interface UpdateMeetingRequest {
  title?: string;
  channel?: MeetingChannel;
  languageHint?: LanguageHint;
  locationName?: string;
  consentNotes?: string;
  recordingAllowed?: boolean;
}

export interface ChatRequest {
  message: string;
  threadId?: string;
}

export interface ChatResponse {
  threadId: string;
  message: ChatMessage;
  answer: ChatAnswer;
  sources: Array<{
    meetingId: string;
    meetingTitle: string;
    meetingDate: string;
    relevantText: string;
    score: number;
  }>;
}

export interface SearchRequest {
  query: string;
  orgId?: string;
  dateFrom?: string;
  dateTo?: string;
  channel?: MeetingChannel;
  limit?: number;
  offset?: number;
}

export interface SearchResult {
  meetings: Array<Meeting & {
    matchScore: number;
    matchSnippet: string;
  }>;
  total: number;
}

export interface MeetingDetail extends Meeting {
  participants: MeetingParticipant[];
  transcript: Transcript | null;
  segments: TranscriptSegment[];
  notes: MeetingNote | null;
  decisions: Decision[];
  actionItems: ActionItem[];
  risks: RiskItem[];
  topics: Topic[];
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface RegisterRequest {
  email: string;
  password: string;
  fullName: string;
  orgName: string;
}
