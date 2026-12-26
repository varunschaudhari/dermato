import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { getAppVersionInfo } from '../api/client';
import { APP_VERSION, PLAY_STORE_APP_URL, PLAY_STORE_WEB_URL, UpdateDecision, decideUpdate } from '../services/appUpdate';
import { COLORS } from '../constants';

// Re-check when the app comes back to the foreground, at most this often.
const RECHECK_MS = 15 * 60 * 1000;

// Shown only when this build is below the backend's minimum supported
// version (see services/appUpdate.ts). Ordinary updates come from Google
// Play itself, so there is no optional "update available" prompt.
export default function UpdatePrompt() {
  const [update, setUpdate] = useState<UpdateDecision>({ kind: 'none' });
  const lastCheckRef = useRef(0);

  const check = useCallback(async () => {
    lastCheckRef.current = Date.now();
    try {
      const { data } = await getAppVersionInfo();
      setUpdate(decideUpdate(data));
    } catch {
      // Offline or server unreachable: don't block anyone; the next launch retries.
    }
  }, []);

  useEffect(() => {
    check();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && Date.now() - lastCheckRef.current > RECHECK_MS) check();
    });
    return () => sub.remove();
  }, [check]);

  if (update.kind !== 'required') return null;

  const openPlayStore = () => {
    // The Play Store app if installed, else the listing in the browser.
    Linking.openURL(PLAY_STORE_APP_URL).catch(() => Linking.openURL(PLAY_STORE_WEB_URL).catch(() => {}));
  };

  return (
    // onRequestClose is a no-op: the back button can't dismiss a required update.
    <Modal visible transparent animationType="fade" onRequestClose={() => {}} statusBarTranslucent>
      <View style={styles.backdrop}>
        <View style={styles.card} accessibilityViewIsModal>
          <Text style={styles.title}>Update required</Text>
          <Text style={styles.body}>
            {`This version of ClearSkin AI (${APP_VERSION}) is no longer supported. Update to version ${update.minVersion} or later on Google Play to keep using the app.`}
          </Text>
          <View style={styles.actions}>
            <TouchableOpacity style={styles.primary} onPress={openPlayStore} accessibilityRole="button" accessibilityLabel="Update on Google Play">
              <Text style={styles.primaryText}>Update on Google Play</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 380, backgroundColor: '#fff', borderRadius: 16, padding: 20 },
  title: { fontSize: 18, fontWeight: '700', color: COLORS.heading, marginBottom: 8 },
  body: { fontSize: 14, color: '#374151', lineHeight: 20 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 18 },
  primary: { backgroundColor: COLORS.teal, borderRadius: 10, paddingVertical: 11, paddingHorizontal: 18 },
  primaryText: { color: '#fff', fontWeight: '700', fontSize: 14 },
});
