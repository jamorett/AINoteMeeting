// ======================================
// Root Layout — Navigation Structure
// ======================================
import React, { useEffect } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { View, ActivityIndicator, StyleSheet, Text, Pressable } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useAuthStore } from '../src/stores/authStore';
import { colors, spacing, typography } from '../src/theme';
import Purchases from 'react-native-purchases';
import { Platform } from 'react-native';

import { Ionicons } from '@expo/vector-icons';

export function ErrorBoundary({ error, retry }: { error: Error; retry: () => void }) {
  return (
    <View style={[styles.splash, { padding: spacing['2xl'] }]}>
      <View style={{
        width: 80, height: 80, borderRadius: 40,
        backgroundColor: colors.error + '15',
        alignItems: 'center', justifyContent: 'center', marginBottom: spacing.xl,
      }}>
        <Ionicons name="warning-outline" size={40} color={colors.error} />
      </View>
      <Text style={[typography.h2, { color: colors.textPrimary, marginBottom: spacing.sm }]}>Something went wrong</Text>
      <Text style={[typography.body, { color: colors.textSecondary, textAlign: 'center', marginBottom: spacing.xl }]}>
        {error.message}
      </Text>
      <View style={{ flexDirection: 'row', gap: spacing.md }}>
        <Pressable
          onPress={retry}
          style={{
            flexDirection: 'row', alignItems: 'center',
            backgroundColor: colors.primary,
            paddingHorizontal: spacing.xl, paddingVertical: spacing.md + 2,
            borderRadius: 12,
          }}
        >
          <Ionicons name="refresh-outline" size={18} color={colors.textOnPrimary} />
          <Text style={[typography.captionMedium, { color: colors.textOnPrimary, marginLeft: spacing.sm }]}>
            Try Again
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

export default function RootLayout() {
  const { isAuthenticated, isLoading, initialize } = useAuthStore();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    initialize();

    // Initialize RevenueCat
    if (Platform.OS === 'ios') {
      Purchases.configure({ apiKey: 'test_rsXqHTpuzQCWMxOrydHqLdbEKrK' });
    } else if (Platform.OS === 'android') {
      // You will need a separate key for Google Play
      // Purchases.configure({ apiKey: 'public_google_api_key_here' });
    }
  }, []);

  useEffect(() => {
    if (isLoading) return;

    const inAuthGroup = segments[0] === '(auth)';

    if (!isAuthenticated && !inAuthGroup) {
      router.replace('/(auth)');
    } else if (isAuthenticated && inAuthGroup) {
      router.replace('/(tabs)');
    }
  }, [isAuthenticated, isLoading, segments]);

  if (isLoading) {
    return (
      <View style={styles.splash}>
        <ActivityIndicator size="large" color={colors.primary} />
        <StatusBar style="dark" backgroundColor={colors.background} />
      </View>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <StatusBar style="dark" backgroundColor={colors.background} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
          animation: 'slide_from_right',
        }}
      >
        <Stack.Screen name="(auth)" options={{ animation: 'fade' }} />
        <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
        <Stack.Screen
          name="meeting/[id]"
          options={{ animation: 'slide_from_right' }}
        />
        <Stack.Screen
          name="recording/[id]"
          options={{ animation: 'slide_from_bottom', gestureEnabled: false }}
        />
        <Stack.Screen
          name="processing/[id]"
          options={{ animation: 'fade', gestureEnabled: false }}
        />
      </Stack>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
