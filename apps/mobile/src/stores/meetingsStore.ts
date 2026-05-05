import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, apiUpload } from '../services/api';

export interface Folder {
  id: string;
  name: string;
  description?: string;
  createdAt: string;
}

interface Meeting {
  id: string;
  title: string;
  channel: string;
  languageHint: string;
  startedAt: string | null;
  endedAt: string | null;
  transcriptStatus: string;
  notesStatus: string;
  createdAt: string;
}

interface MeetingDetail extends Meeting {
  participants: any[];
  audio: any[];
  transcript: any;
  segments: any[];
  speakers: any[];
  notes: any;
  decisions: any[];
  actionItems: any[];
  risks: any[];
  topics: any[];
}

interface MeetingsState {
  folders: Folder[];
  meetings: Meeting[];
  currentMeeting: MeetingDetail | null;
  isLoading: boolean;
  isProcessing: boolean;
  error: string | null;
  total: number;
  page: number;
  activeFolderId: string | null;

  fetchFolders: () => Promise<void>;
  createFolder: (name: string, description?: string) => Promise<string>;
  setActiveFolder: (id: string | null) => void;
  fetchMeetings: (search?: string, folderId?: string | null, page?: number) => Promise<void>;
  fetchMeetingDetail: (id: string) => Promise<void>;
  createMeeting: (data: { title: string; channel: string; languageHint: string; folderId?: string }) => Promise<string>;
  deleteMeeting: (id: string) => Promise<void>;
  moveMeetingToFolder: (meetingId: string, folderId: string | null) => Promise<void>;
  startMeeting: (id: string) => Promise<void>;
  stopMeeting: (id: string) => Promise<void>;
  uploadAudio: (meetingId: string, uri: string) => Promise<void>;
  transcribeMeeting: (id: string) => Promise<void>;
  extractNotes: (id: string) => Promise<void>;
  processFullPipeline: (id: string) => Promise<void>;
  renameSpeaker: (meetingId: string, speakerId: string, newName: string) => Promise<void>;
  updateMeetingTitle: (meetingId: string, title: string) => Promise<void>;
  clearError: () => void;
}

export const useMeetingsStore = create<MeetingsState>()(
  persist(
    (set, get) => ({
      folders: [],
      meetings: [],
      currentMeeting: null,
      isLoading: false,
  isProcessing: false,
  error: null,
  total: 0,
  page: 1,
  activeFolderId: null,

  fetchFolders: async () => {
    try {
      const res = await api('/folders');
      set({ folders: res.data });
    } catch (err: any) {
      console.error('Failed to fetch folders', err);
    }
  },

  createFolder: async (name, description) => {
    const res = await api('/folders', {
      method: 'POST',
      body: JSON.stringify({ name, description }),
    });
    get().fetchFolders();
    return res.data.id;
  },

  setActiveFolder: (id) => {
    set({ activeFolderId: id });
    get().fetchMeetings('', id);
  },

  fetchMeetings: async (search, folderId, page = 1) => {
    // Only set loading if it's the first page
    if (page === 1) {
      set({ isLoading: true, error: null });
    }
    try {
      const activeFolder = folderId !== undefined ? folderId : get().activeFolderId;
      const params = new URLSearchParams();
      if (search) params.append('search', search);
      if (activeFolder) params.append('folderId', activeFolder);
      params.append('page', page.toString());
      params.append('pageSize', '20');
      
      const query = params.toString() ? `?${params.toString()}` : '';
      const res = await api(`/meetings${query}`);
      
      set((state) => ({ 
        meetings: page === 1 ? res.data : [...state.meetings, ...res.data], 
        total: res.total || 0,
        page,
        isLoading: false 
      }));
    } catch (err: any) {
      set({ error: err.message, isLoading: false });
    }
  },

  fetchMeetingDetail: async (id) => {
    set({ isLoading: true, error: null });
    try {
      const res = await api(`/meetings/${id}`);
      set({ currentMeeting: res.data, isLoading: false });
    } catch (err: any) {
      set({ error: err.message, isLoading: false });
    }
  },

  createMeeting: async (data) => {
    set({ isLoading: true, error: null });
    try {
      const res = await api('/meetings', {
        method: 'POST',
        body: JSON.stringify(data),
      });
      set({ isLoading: false });
      return res.data.id;
    } catch (err: any) {
      set({ error: err.message, isLoading: false });
      throw err;
    }
  },

  deleteMeeting: async (id: string) => {
    try {
      await api(`/meetings/${id}`, { method: 'DELETE' });
      set((state) => ({
        meetings: state.meetings.filter(m => m.id !== id),
        total: state.total - 1,
      }));
    } catch (err: any) {
      console.error('Failed to delete meeting', err);
      throw err;
    }
  },

  moveMeetingToFolder: async (meetingId, folderId) => {
    set({ isProcessing: true });
    try {
      await api(`/meetings/${meetingId}`, {
        method: 'PATCH',
        body: JSON.stringify({ folderId }),
      });
      // refresh lists
      if (get().currentMeeting?.id === meetingId) {
        await get().fetchMeetingDetail(meetingId);
      }
      await get().fetchMeetings('', get().activeFolderId);
      set({ isProcessing: false });
    } catch (err: any) {
      set({ error: err.message, isProcessing: false });
      throw err;
    }
  },

  startMeeting: async (id) => {
    try {
      await api(`/meetings/${id}/start`, { method: 'POST' });
    } catch (err: any) {
      set({ error: err.message });
    }
  },

  stopMeeting: async (id) => {
    try {
      await api(`/meetings/${id}/stop`, { method: 'POST' });
    } catch (err: any) {
      set({ error: err.message });
    }
  },

  uploadAudio: async (meetingId, uri) => {
    set({ isProcessing: true });
    try {
      const formData = new FormData();
      formData.append('audio', {
        uri,
        name: 'recording.m4a',
        type: 'audio/m4a',
      } as any);
      await apiUpload(`/meetings/${meetingId}/audio`, formData);
    } catch (err: any) {
      set({ error: err.message, isProcessing: false });
      throw err;
    }
  },

  transcribeMeeting: async (id) => {
    try {
      await api(`/meetings/${id}/transcribe`, { method: 'POST' });
    } catch (err: any) {
      set({ error: err.message });
      throw err;
    }
  },

  extractNotes: async (id) => {
    try {
      await api(`/meetings/${id}/extract`, { method: 'POST' });
    } catch (err: any) {
      set({ error: err.message });
      throw err;
    }
  },

  processFullPipeline: async (id) => {
    set({ isProcessing: true, error: null });
    try {
      // Upload → Transcribe → Extract (sequential)
      await get().transcribeMeeting(id);
      await get().extractNotes(id);
      await get().fetchMeetingDetail(id);
      set({ isProcessing: false });
    } catch (err: any) {
      set({ error: err.message, isProcessing: false });
      throw err;
    }
  },

      clearError: () => set({ error: null }),

      renameSpeaker: async (meetingId: string, speakerId: string, newName: string) => {
        // Optimistic update — instantly show the new name in UI
        set((state) => {
          if (!state.currentMeeting || state.currentMeeting.id !== meetingId) return state;
          return {
            currentMeeting: {
              ...state.currentMeeting,
              speakers: state.currentMeeting.speakers.map((s: any) =>
                s.id === speakerId ? { ...s, displayName: newName, isVerified: true } : s,
              ),
            },
          };
        });

        try {
          await api(`/meetings/${meetingId}/speakers/${speakerId}`, {
            method: 'PATCH',
            body: JSON.stringify({ displayName: newName }),
          });
        } catch (err: any) {
          console.error('Failed to rename speaker', err);
          // Revert on failure by re-fetching
          await get().fetchMeetingDetail(meetingId);
          throw err;
        }
      },

      updateMeetingTitle: async (meetingId: string, title: string) => {
        // Optimistic update
        set((state) => {
          if (!state.currentMeeting || state.currentMeeting.id !== meetingId) return state;
          return {
            currentMeeting: {
              ...state.currentMeeting,
              title,
            },
          };
        });

        try {
          await api(`/meetings/${meetingId}`, {
            method: 'PATCH',
            body: JSON.stringify({ title }),
          });
          get().fetchMeetings('', get().activeFolderId);
        } catch (err: any) {
          console.error('Failed to update title', err);
          await get().fetchMeetingDetail(meetingId);
          throw err;
        }
      },
    }),
    {
      name: 'meetings-storage',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({ 
        meetings: state.meetings, 
        folders: state.folders,
      }), // only persist data, not loading states or sensitive meeting details
    }
  )
);
