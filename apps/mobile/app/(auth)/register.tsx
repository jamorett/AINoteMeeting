// ======================================
// Register Screen
// ======================================
import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Pressable,
} from 'react-native';
import { useRouter } from 'expo-router';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { Button } from '../../src/components';
import { useAuthStore } from '../../src/stores/authStore';
import { colors, spacing, typography, borderRadius } from '../../src/theme';

export default function RegisterScreen() {
  const router = useRouter();
  const { register, isLoading, error, clearError } = useAuthStore();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [orgName, setOrgName] = useState('');

  const handleRegister = async () => {
    try {
      await register({ email, password, fullName, orgName });
    } catch {}
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Animated.View entering={FadeInDown.delay(100).duration(600)} style={styles.header}>
          <Text style={[typography.h1, { color: colors.textPrimary }]}>
            Create your account
          </Text>
          <Text style={[typography.body, { color: colors.textSecondary, marginTop: spacing.sm }]}>
            Set up your team in seconds
          </Text>
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(250).duration(600)} style={styles.form}>
          {error && (
            <View style={styles.errorBanner}>
              <Text style={[typography.caption, { color: colors.error }]}>{error}</Text>
            </View>
          )}

          <View style={styles.inputGroup}>
            <Text style={[typography.label, { color: colors.textTertiary, marginBottom: spacing.sm }]}>
              YOUR NAME
            </Text>
            <TextInput
              style={styles.input}
              value={fullName}
              onChangeText={(t) => { setFullName(t); clearError(); }}
              placeholder="Jane Smith"
              placeholderTextColor={colors.textTertiary}
              autoComplete="name"
            />
          </View>

          <View style={styles.inputGroup}>
            <Text style={[typography.label, { color: colors.textTertiary, marginBottom: spacing.sm }]}>
              TEAM / COMPANY NAME
            </Text>
            <TextInput
              style={styles.input}
              value={orgName}
              onChangeText={(t) => { setOrgName(t); clearError(); }}
              placeholder="Acme Corp"
              placeholderTextColor={colors.textTertiary}
            />
          </View>

          <View style={styles.inputGroup}>
            <Text style={[typography.label, { color: colors.textTertiary, marginBottom: spacing.sm }]}>
              EMAIL
            </Text>
            <TextInput
              style={styles.input}
              value={email}
              onChangeText={(t) => { setEmail(t); clearError(); }}
              placeholder="you@company.com"
              placeholderTextColor={colors.textTertiary}
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
            />
          </View>

          <View style={styles.inputGroup}>
            <Text style={[typography.label, { color: colors.textTertiary, marginBottom: spacing.sm }]}>
              PASSWORD
            </Text>
            <TextInput
              style={styles.input}
              value={password}
              onChangeText={(t) => { setPassword(t); clearError(); }}
              placeholder="At least 8 characters"
              placeholderTextColor={colors.textTertiary}
              secureTextEntry
              autoComplete="new-password"
            />
          </View>

          <Button
            title="Create Account"
            onPress={handleRegister}
            loading={isLoading}
            disabled={!email || !password || !fullName || !orgName}
            size="lg"
            style={{ marginTop: spacing.lg }}
          />
        </Animated.View>

        <View style={styles.footer}>
          <Text style={[typography.caption, { color: colors.textSecondary }]}>
            Already have an account?{' '}
          </Text>
          <Pressable onPress={() => router.back()}>
            <Text style={[typography.captionMedium, { color: colors.primary }]}>Sign in</Text>
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: spacing['3xl'],
    paddingVertical: spacing['5xl'],
  },
  header: { marginBottom: spacing['3xl'] },
  form: { gap: spacing.lg },
  inputGroup: { gap: 0 },
  input: {
    height: 52,
    backgroundColor: colors.surfaceElevated,
    borderRadius: borderRadius.md,
    paddingHorizontal: spacing.lg,
    ...typography.body,
    color: colors.textPrimary,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  errorBanner: {
    backgroundColor: colors.primary + '10',
    borderRadius: borderRadius.sm,
    padding: spacing.md,
    borderLeftWidth: 3,
    borderLeftColor: colors.primary,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: spacing['3xl'],
  },
});
