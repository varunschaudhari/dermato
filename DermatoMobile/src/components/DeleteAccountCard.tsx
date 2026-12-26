import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { deleteMyAccount, getErrorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { COLORS } from '../constants';
import FormError from './FormError';

// In-app account deletion, required by Google Play for apps with sign-up.
// What's erased must match backend/app/services/account_deletion.py and
// frontend/public/delete-account.html.
const ERASED = [
  'Your login and profile',
  'All your scans and their photos',
  'Treatment plans, messages and appointments',
];

export default function DeleteAccountCard() {
  const { logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  const cancel = () => {
    setOpen(false);
    setPassword('');
    setError('');
  };

  const confirm = async () => {
    setDeleting(true);
    setError('');
    try {
      await deleteMyAccount(password);
      // The account no longer exists, so this just clears the local session
      // and returns to the login screen.
      await logout();
    } catch (err) {
      setError(getErrorMessage(err, "Couldn't delete your account. Check your connection and try again."));
      setDeleting(false);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Delete account</Text>
      {!open ? (
        <>
          <Text style={styles.body}>Permanently erase your ClearSkin AI account and everything in it.</Text>
          <TouchableOpacity style={styles.openButton} onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel="Delete my account">
            <Text style={styles.openButtonText}>Delete my account</Text>
          </TouchableOpacity>
        </>
      ) : (
        <>
          <Text style={styles.body}>This can't be undone. The following are erased immediately:</Text>
          {ERASED.map((item) => (
            <Text key={item} style={styles.bullet}>{`\u2022 ${item}`}</Text>
          ))}
          <Text style={styles.label}>Enter your password to confirm</Text>
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            editable={!deleting}
            accessibilityLabel="Password"
          />
          {error ? <FormError message={error} /> : null}
          <TouchableOpacity
            style={[styles.deleteButton, (!password || deleting) && styles.disabled]}
            onPress={confirm}
            disabled={!password || deleting}
            accessibilityRole="button"
            accessibilityLabel="Permanently delete my account"
          >
            {deleting ? <ActivityIndicator color="#fff" /> : <Text style={styles.deleteButtonText}>Permanently delete my account</Text>}
          </TouchableOpacity>
          <TouchableOpacity style={styles.cancelButton} onPress={cancel} disabled={deleting} accessibilityRole="button" accessibilityLabel="Cancel">
            <Text style={styles.cancelButtonText}>Cancel</Text>
          </TouchableOpacity>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 14, padding: 16, marginBottom: 16, borderWidth: 1, borderColor: '#fecaca' },
  title: { fontSize: 15, fontWeight: '700', color: '#b91c1c', marginBottom: 6 },
  body: { fontSize: 13, color: COLORS.secondaryText, lineHeight: 19 },
  bullet: { fontSize: 13, color: COLORS.heading, lineHeight: 20, marginTop: 2 },
  label: { fontSize: 12, color: COLORS.secondaryText, marginTop: 14, marginBottom: 4 },
  input: { borderWidth: 1, borderColor: COLORS.divider, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: COLORS.heading },
  openButton: { borderWidth: 1, borderColor: '#dc2626', borderRadius: 10, paddingVertical: 11, alignItems: 'center', marginTop: 12 },
  openButtonText: { color: '#dc2626', fontWeight: '700', fontSize: 14 },
  deleteButton: { backgroundColor: '#dc2626', borderRadius: 10, paddingVertical: 12, alignItems: 'center', marginTop: 14 },
  deleteButtonText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  disabled: { opacity: 0.5 },
  cancelButton: { alignItems: 'center', paddingVertical: 10, marginTop: 4 },
  cancelButtonText: { color: COLORS.secondaryText, fontWeight: '600', fontSize: 14 },
});
