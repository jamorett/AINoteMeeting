import { RecordingOptions, IOSOutputFormat, AudioQuality } from 'expo-audio';

export const MAX_FIDELITY_RECORDING_OPTIONS: RecordingOptions = {
  extension: '.m4a',
  sampleRate: 48000,
  numberOfChannels: 2,
  bitRate: 256000,
  android: {
    outputFormat: 'mpeg4',
    audioEncoder: 'aac',
    audioSource: 'unprocessed',
  },
  ios: {
    outputFormat: IOSOutputFormat.MPEG4AAC,
    audioQuality: AudioQuality.MAX,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: {
    mimeType: 'audio/webm',
    bitsPerSecond: 256000,
  },
};
