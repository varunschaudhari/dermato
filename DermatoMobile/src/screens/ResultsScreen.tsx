import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, Image, ScrollView, StyleSheet, TouchableOpacity, TextInput, Dimensions, Share, LayoutAnimation } from 'react-native';
import Svg, { Rect, Polygon, Polyline } from 'react-native-svg';
import { RouteProp, useRoute, useNavigation, useFocusEffect } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  Cpu,
  FlaskConical,
  AlertTriangle,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
  ChevronDown,
  ChevronUp,
  Home as HomeRemedyIcon,
  Pill,
  Stethoscope,
  ArrowUpCircle,
  Images,
  CalendarClock,
  StickyNote,
  Share2,
} from 'lucide-react-native';
import {
  absoluteUrl,
  getPatientSessions,
  getTreatmentPlans,
  updatePatientNote,
  getConditionEducation,
  AnalyzeResult,
  ConditionEducation,
  SessionOut,
  TreatmentPlanOut,
} from '../api/client';
import { computeSkinScoreFromSeverities, computeSkinScoreFromSession, scoreMeta } from '../utils/skinScore';
import { CONDITION_LABELS, SEVERITY_META, COLORS } from '../constants';
import BeforeAfterPhotoToggle from '../components/BeforeAfterPhotoToggle';
import { previousComparableSession, formatScanTypes } from '../utils/scanTypes';
import { useAuth } from '../context/AuthContext';

type RootStackParamList = {
  MainTabs: { screen: string } | undefined;
  Results: { result: AnalyzeResult };
  Appointments: undefined;
  Analyze: undefined;
  Progress: undefined;
};

const FILTER_CONDITIONS = ['acne', 'wrinkle', 'pigmentation', 'pore'];

const OVERLAY_META: Record<string, { label: string; color: string }> = {
  acne: { label: 'Acne', color: '#ef4444' },
  pigmentation: { label: 'Pigmentation', color: '#a855f7' },
  wrinkle: { label: 'Wrinkles', color: '#0ea5e9' },
};

const DETECTION_CATEGORY: Record<string, string> = {
  blackheads: 'acne', nodules: 'acne', papules: 'acne', pustules: 'acne', whiteheads: 'acne',
  'dark spot': 'pigmentation',
  Acne: 'acne', Blackheads: 'acne', Whiteheads: 'acne',
  'Dark-Spots': 'pigmentation',
  Wrinkles: 'wrinkle',
  'Enlarged-Pores': 'pore',
  'Dry-Skin': 'other', Eyebags: 'other', 'Oily-Skin': 'other', 'Skin-Redness': 'other',
};

const CATEGORY_COLOR: Record<string, string> = {
  acne: '#ef4444', pigmentation: '#a855f7', wrinkle: '#0ea5e9', pore: '#d97706', other: '#9ca3af',
};

const REC_TYPE_ICON: Record<string, typeof Pill> = {
  'Home remedy': HomeRemedyIcon,
  'OTC Cosmeceutical': Pill,
  Referral: Stethoscope,
};

const SEVERITY_NUM: Record<string, number> = { mild: 1, moderate: 2, severe: 3 };

const DELTA_META: Record<string, { color: string; icon: typeof ArrowUpRight; label: string }> = {
  improved: { color: '#059669', icon: ArrowDownRight, label: 'improved' },
  same: { color: '#9ca3af', icon: Minus, label: 'unchanged' },
  worsened: { color: '#dc2626', icon: ArrowUpRight, label: 'worsened' },
};

const SEVERITY_BAR_PCT: Record<string, number> = { mild: 33, moderate: 66, severe: 100 };

// "mild" is the floor of the 3-tier severity scale (there's no "clear" tier
// server-side — see severity_classifier.py's _decide), so a genuinely
// flawless reading (wsi exactly 0: nothing detected in any of the weighted
// signals) still comes back as "mild", which reads as "you have a mild
// condition" rather than "nothing found". This relabels that one case for
// display only. wsi is null for pore (no WSI system there yet), so pore's
// "mild" label is untouched. Mirrors web's ResultsPage.jsx severityLabel.
function severityLabel(level: string, wsi: number | null | undefined): string {
  return level === 'mild' && wsi === 0 ? 'Clear' : (SEVERITY_META[level] ?? SEVERITY_META.mild).label;
}

function SeverityBar({ condition, level, wsi }: { condition: string; level: string; wsi?: number | null }) {
  const meta = SEVERITY_META[level] ?? SEVERITY_META.mild;
  return (
    <View style={styles.severityBarRow}>
      <Text style={styles.severityBarLabel}>{CONDITION_LABELS[condition] ?? condition}</Text>
      <View style={styles.severityBarTrack}>
        <View
          style={[
            styles.severityBarFill,
            { width: `${SEVERITY_BAR_PCT[level] ?? 0}%`, backgroundColor: meta.color },
          ]}
        />
      </View>
      <View style={[styles.severityPill, { backgroundColor: meta.bg }]}>
        <Text style={[styles.severityPillText, { color: meta.color }]}>{severityLabel(level, wsi)}</Text>
      </View>
    </View>
  );
}

// Same nudge as the web app's ResultsPage: surfaces the recheck date(s)
// treatment_tracker.py already computed for the plan(s) this exact analysis
// just created, right here at the moment of highest attention.
function RecheckReminder({ plans, sessionId, conditionsShown }: { plans: TreatmentPlanOut[]; sessionId: number; conditionsShown: string[] }) {
  const justCreated = plans.filter(
    (p) => p.started_session_id === sessionId && p.expected_recheck_at && conditionsShown.includes(p.condition)
  );
  if (justCreated.length === 0) return null;

  const firstDate = new Date(justCreated[0].expected_recheck_at as string).toLocaleDateString(undefined, {
    month: 'long',
    day: 'numeric',
  });

  return (
    <View style={[styles.alertBanner, styles.alertInfo]}>
      <CalendarClock size={18} color="#0f766e" style={{ marginTop: 1 }} />
      <View style={{ flex: 1 }}>
        <Text style={[styles.alertText, styles.alertTextInfo]}>
          We'll check back with you around {firstDate} to see how things are progressing.
        </Text>
        {justCreated.length > 1 && (
          <Text style={styles.alertFootnote}>
            Rechecks scheduled:{' '}
            {justCreated
              .map(
                (p) =>
                  `${p.condition} on ${new Date(p.expected_recheck_at as string).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                  })}`
              )
              .join(', ')}
            .
          </Text>
        )}
      </View>
    </View>
  );
}

function PatientNoteCard({ sessionId }: { sessionId: number }) {
  const [note, setNote] = useState('');
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      await updatePatientNote(sessionId, note);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  if (!editing && !note) {
    return (
      <View style={styles.card}>
        <View style={styles.noteHeaderRow}>
          <View style={styles.cardTitleRow}>
            <StickyNote size={16} color="#0d9488" />
            <Text style={styles.cardTitle}>My Notes</Text>
          </View>
          <TouchableOpacity onPress={() => setEditing(true)} accessibilityRole="button" accessibilityLabel="Add a note">
            <Text style={styles.noteAction}>Add a note</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <View style={styles.cardTitleRow}>
        <StickyNote size={16} color="#0d9488" />
        <Text style={styles.cardTitle}>My Notes</Text>
      </View>
      {editing ? (
        <View style={{ width: '100%', marginTop: 10 }}>
          <TextInput
            value={note}
            onChangeText={setNote}
            multiline
            numberOfLines={3}
            placeholder="e.g. Started a new moisturizer today"
            style={styles.noteInput}
          />
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
            <TouchableOpacity
              onPress={handleSave}
              disabled={saving}
              accessibilityRole="button"
              accessibilityLabel={saving ? 'Saving note' : 'Save note'}
            >
              <Text style={styles.noteSave}>{saving ? 'Saving...' : 'Save'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setEditing(false)}
              accessibilityRole="button"
              accessibilityLabel="Cancel editing note"
            >
              <Text style={styles.noteCancel}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <View style={styles.noteHeaderRow}>
          <Text style={styles.noteText}>{note}</Text>
          <TouchableOpacity onPress={() => setEditing(true)} accessibilityRole="button" accessibilityLabel="Edit note">
            <Text style={styles.noteAction}>Edit</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

function AboutConditionCard({ condition, info }: { condition: string; info: ConditionEducation }) {
  const [open, setOpen] = useState(false);

  return (
    <View style={styles.card}>
      <TouchableOpacity
        onPress={() => setOpen((v) => !v)}
        style={styles.aboutHeaderRow}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`About ${CONDITION_LABELS[condition] ?? condition}`}
      >
        <Text style={styles.cardTitle}>About {CONDITION_LABELS[condition] ?? condition}</Text>
        {open ? <ChevronUp size={18} color={COLORS.mutedGray} /> : <ChevronDown size={18} color={COLORS.mutedGray} />}
      </TouchableOpacity>
      {open && (
        <View style={{ marginTop: 10, gap: 10 }}>
          <View>
            <Text style={styles.aboutLabel}>Causes</Text>
            <Text style={styles.aboutText}>{info.causes}</Text>
          </View>
          <View>
            <Text style={styles.aboutLabel}>What to expect</Text>
            <Text style={styles.aboutText}>{info.what_to_expect}</Text>
          </View>
          <View>
            <Text style={styles.aboutLabel}>Timeline</Text>
            <Text style={styles.aboutText}>{info.timeline}</Text>
          </View>
        </View>
      )}
    </View>
  );
}

function SeverityGuideCard() {
  const [open, setOpen] = useState(false);

  return (
    <View style={styles.card}>
      <TouchableOpacity
        onPress={() => setOpen((v) => !v)}
        style={styles.aboutHeaderRow}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel="What do these severity levels mean?"
      >
        <Text style={styles.cardTitle}>What do these severity levels mean?</Text>
        {open ? <ChevronUp size={18} color={COLORS.mutedGray} /> : <ChevronDown size={18} color={COLORS.mutedGray} />}
      </TouchableOpacity>
      {open && (
        <View style={{ marginTop: 10, gap: 10 }}>
          <View>
            <Text style={styles.aboutLabel}>Mild</Text>
            <Text style={styles.aboutText}>A home skincare routine is typically enough to manage this.</Text>
          </View>
          <View>
            <Text style={styles.aboutLabel}>Moderate</Text>
            <Text style={styles.aboutText}>An over-the-counter (OTC) treatment is typically recommended alongside your home routine.</Text>
          </View>
          <View>
            <Text style={styles.aboutLabel}>Severe</Text>
            <Text style={styles.aboutText}>Worth seeing a dermatologist in person rather than self-treating.</Text>
          </View>
          <View>
            <Text style={styles.aboutLabel}>Escalated</Text>
            <Text style={styles.aboutText}>Previous remedies for this condition haven't helped, so the recommendation was bumped up a tier instead of repeating what didn't work.</Text>
          </View>
        </View>
      )}
    </View>
  );
}

export default function ResultsScreen() {
  const route = useRoute<RouteProp<RootStackParamList, 'Results'>>();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { role } = useAuth();
  // Analyze/History/Progress are MainTabs children for a patient, but root-
  // Stack siblings for a dermatologist (see App.tsx) -- these two navigation
  // shapes need different navigate() calls to reach the same screen.
  const isPatient = role === 'patient';
  const { result } = route.params;
  const {
    severity, recommendations, model_powered: modelPowered, ml_detections: mlDetections,
    previous_severity: previousSeverity = {}, flags = {}, overlays = {}, image_url: imageUrl, patient_id: patientId,
    wsi = {},
  } = result;
  const detections = mlDetections?.detections ?? [];

  const [showDetails, setShowDetails] = useState(false);
  const [activeOverlays, setActiveOverlays] = useState<string[]>([]);
  const [sessions, setSessions] = useState<SessionOut[]>([]);
  const [plans, setPlans] = useState<TreatmentPlanOut[]>([]);
  const [education, setEducation] = useState<ConditionEducation[]>([]);
  const [imageSize, setImageSize] = useState<{ width: number; height: number } | null>(null);
  const [selected, setSelected] = useState<string[]>(FILTER_CONDITIONS);

  const toggleFilterCondition = (c: string) => {
    setSelected((prev) => {
      if (prev.includes(c)) return prev.length === 1 ? prev : prev.filter((x) => x !== c);
      return [...prev, c];
    });
  };

  useFocusEffect(
    useCallback(() => {
      getPatientSessions(patientId)
        .then((r) => setSessions(r.data))
        .catch((err) => console.warn('Failed to load sessions/plans for results extras:', err));
      getTreatmentPlans(patientId)
        .then((r) => setPlans(r.data))
        .catch((err) => console.warn('Failed to load sessions/plans for results extras:', err));
    }, [patientId])
  );

  useEffect(() => {
    getConditionEducation()
      .then((r) => setEducation(r.data))
      .catch((err) => console.warn('Failed to load condition education:', err));
  }, []);

  useEffect(() => {
    if (!imageUrl) return;
    Image.getSize(
      absoluteUrl(imageUrl),
      (width, height) => setImageSize({ width, height }),
      () => {}
    );
  }, [imageUrl]);

  // This scan's "before" is the latest earlier scan of the same type (acne vs
  // acne, never acne vs pigmentation) — same logic as the web app's
  // ResultsPage. Looked up by id rather than assuming this scan is last.
  const previousSession = previousComparableSession(sessions, result.session_id);

  const severityToShow = useMemo(
    () => Object.fromEntries(Object.entries(severity).filter(([k]) => selected.includes(k))),
    [severity, selected]
  );
  const recommendationsToShow = useMemo(
    () => Object.entries(recommendations).filter(([k]) => k !== 'disclaimer' && selected.includes(k)),
    [recommendations, selected]
  );
  const hasReferral = recommendationsToShow.some(([, rec]) => (rec as any).type === 'Referral');
  const hasSevere = Object.values(severityToShow).some((v) => v === 'severe');
  const needsAttention = hasReferral || hasSevere;

  const overlayChoices = Object.keys(OVERLAY_META).filter(
    (k) => ((overlays as any)[k]?.length ?? 0) > 0 && selected.includes(k)
  );

  const skinScore = computeSkinScoreFromSeverities(severity);
  const previousScore = computeSkinScoreFromSeverities(previousSeverity);
  const scoreInfo = scoreMeta(skinScore);
  const scoreDelta = previousScore != null && skinScore != null ? skinScore - previousScore : null;

  const screenWidth = Dimensions.get('window').width - 40;
  const renderedImageHeight = imageSize ? (screenWidth * imageSize.height) / imageSize.width : 260;

  const detectionCategoriesShown = [...new Set(detections.map((d) => DETECTION_CATEGORY[d.label] ?? 'other'))];

  const toggleOverlay = (key: string) => {
    setActiveOverlays((prev) => (prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key]));
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ padding: 20 }}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>Analysis Results</Text>
        <View style={styles.modelBadge}>
          {modelPowered ? <Cpu size={12} color="#0d9488" /> : <FlaskConical size={12} color="#0d9488" />}
          <Text style={styles.modelBadgeText}>{modelPowered ? 'AI model-powered' : 'Classical CV'}</Text>
        </View>
      </View>

      <Text style={styles.filterLabel}>What would you like to see?</Text>
      <View style={styles.chipsRow}>
        {FILTER_CONDITIONS.map((c) => {
          const active = selected.includes(c);
          return (
            <TouchableOpacity
              key={c}
              onPress={() => toggleFilterCondition(c)}
              style={[styles.chip, active && styles.chipActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={CONDITION_LABELS[c]}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{CONDITION_LABELS[c]}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={[styles.alertBanner, needsAttention ? styles.alertWarning : styles.alertInfo]}>
        <AlertTriangle size={18} color={needsAttention ? '#92400e' : '#0f766e'} style={{ marginTop: 1 }} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.alertText, needsAttention ? styles.alertTextWarning : styles.alertTextInfo]}>
            {needsAttention
              ? 'One or more areas are worth a professional look — see the recommendation below.'
              : 'Your results look manageable — see your personalized recommendations below.'}
          </Text>
          <Text style={styles.alertFootnote}>
            This is not a diagnosis and does not replace a clinical visit. See a doctor promptly if any area is
            bleeding, rapidly changing, or not healing — regardless of this result.
          </Text>
        </View>
      </View>

      <RecheckReminder plans={plans} sessionId={result.session_id} conditionsShown={Object.keys(severityToShow)} />

      {skinScore != null && (
        <View style={styles.hero}>
          <Text style={styles.heroLabel}>SKIN HEALTH SCORE</Text>
          <View style={styles.heroRow}>
            <Text style={styles.heroScore}>{skinScore}</Text>
            <Text style={styles.heroOutOf}>/ 100</Text>
          </View>
          <View style={styles.heroFooterRow}>
            <View style={styles.heroPill}>
              <Text style={styles.heroPillText}>{scoreInfo.label}</Text>
            </View>
            {scoreDelta != null && scoreDelta !== 0 && (
              <Text style={[styles.heroDelta, { color: scoreDelta > 0 ? '#86efac' : '#fca5a5' }]}>
                {scoreDelta > 0 ? '↑' : '↓'} {scoreDelta > 0 ? '+' : ''}
                {scoreDelta} vs. last visit
              </Text>
            )}
          </View>
        </View>
      )}

      {imageUrl && (
        <View style={styles.card}>
          <View style={[styles.photoWrap, { height: renderedImageHeight }]}>
            <Image
              source={{ uri: absoluteUrl(imageUrl) }}
              style={StyleSheet.absoluteFill}
              resizeMode="contain"
              accessibilityLabel="Analyzed photo with detected features"
            />
            {detections.map((d, i) => {
              const cat = DETECTION_CATEGORY[d.label] ?? 'other';
              const color = CATEGORY_COLOR[cat];
              const [x0, y0, x1, y1] = d.box;
              return (
                <View
                  key={i}
                  style={{
                    position: 'absolute',
                    left: `${x0 * 100}%`,
                    top: `${y0 * 100}%`,
                    width: `${(x1 - x0) * 100}%`,
                    height: `${(y1 - y0) * 100}%`,
                    borderWidth: 2,
                    borderColor: color,
                    borderRadius: 2,
                  }}
                >
                  <View style={[styles.detectionChip, { backgroundColor: color }]}>
                    <Text style={styles.detectionChipText}>{d.label}</Text>
                  </View>
                </View>
              );
            })}
            {activeOverlays.length > 0 && (
              <Svg style={StyleSheet.absoluteFill} viewBox="0 0 100 100" preserveAspectRatio="none">
                {activeOverlays.includes('acne') &&
                  (overlays.acne ?? []).map((r, i) => (
                    <Rect
                      key={`a${i}`}
                      x={r.box[0] * 100}
                      y={r.box[1] * 100}
                      width={(r.box[2] - r.box[0]) * 100}
                      height={(r.box[3] - r.box[1]) * 100}
                      fill="none"
                      stroke={OVERLAY_META.acne.color}
                      strokeWidth={0.5}
                    />
                  ))}
                {activeOverlays.includes('pigmentation') &&
                  (overlays.pigmentation ?? []).map((r, i) => (
                    <Polygon
                      key={`p${i}`}
                      points={r.polygon.map(([x, y]) => `${x * 100},${y * 100}`).join(' ')}
                      fill={OVERLAY_META.pigmentation.color}
                      fillOpacity={0.18}
                      stroke={OVERLAY_META.pigmentation.color}
                      strokeWidth={0.5}
                    />
                  ))}
                {activeOverlays.includes('wrinkle') &&
                  (overlays.wrinkle ?? []).map((r, i) => (
                    <Polyline
                      key={`w${i}`}
                      points={r.line.map(([x, y]) => `${x * 100},${y * 100}`).join(' ')}
                      fill="none"
                      stroke={OVERLAY_META.wrinkle.color}
                      strokeWidth={0.5}
                    />
                  ))}
              </Svg>
            )}
          </View>

          {overlayChoices.length > 0 && (
            <View style={styles.overlayChipsRow}>
              <Text style={styles.overlayChipsLabel}>Show measured regions:</Text>
              {overlayChoices.map((k) => {
                const active = activeOverlays.includes(k);
                return (
                  <TouchableOpacity
                    key={k}
                    onPress={() => toggleOverlay(k)}
                    style={[
                      styles.overlayChip,
                      active ? { backgroundColor: OVERLAY_META[k].color, borderColor: OVERLAY_META[k].color } : null,
                    ]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={OVERLAY_META[k].label}
                  >
                    <View style={[styles.overlayChipDot, { backgroundColor: active ? '#fff' : OVERLAY_META[k].color }]} />
                    <Text style={[styles.overlayChipText, active && { color: '#fff' }]}>
                      {OVERLAY_META[k].label} ({(overlays as any)[k].length})
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {detections.length > 0 && (
            <>
              <Text style={styles.detectionCount}>
                {detections.length} feature{detections.length === 1 ? '' : 's'} detected by AI
              </Text>
              <View style={styles.legendRow}>
                {detectionCategoriesShown.map((cat) => (
                  <View key={cat} style={styles.legendItem}>
                    <View style={[styles.legendDot, { backgroundColor: CATEGORY_COLOR[cat] }]} />
                    <Text style={styles.legendText}>{CONDITION_LABELS[cat] ?? cat}</Text>
                  </View>
                ))}
              </View>
            </>
          )}
        </View>
      )}

      {previousSession && imageUrl && (
        <View style={styles.card}>
          <View style={styles.cardTitleRow}>
            <Images size={18} color="#0d9488" />
            <Text style={styles.cardTitle}>Before &amp; After</Text>
          </View>
          <Text style={styles.cardSubtitle}>
            {result.scan_types?.length
              ? `Tap the photo to compare with your previous ${formatScanTypes(result.scan_types).toLowerCase()} scan`
              : 'Tap the photo to compare your previous scan and today'}
          </Text>
          <BeforeAfterPhotoToggle
            beforeUri={absoluteUrl(previousSession.image_url)}
            afterUri={absoluteUrl(imageUrl)}
            beforeLabel={new Date(previousSession.captured_at).toLocaleDateString()}
            afterLabel="Today"
            imageStyle={styles.compareImage}
          />
        </View>
      )}

      <View style={styles.grid}>
        {Object.entries(severityToShow).map(([condition, level]) => {
          const meta = SEVERITY_META[level as string] ?? SEVERITY_META.mild;
          const prev = previousSeverity[condition];
          const delta = prev
            ? DELTA_META[
                SEVERITY_NUM[level as string] < SEVERITY_NUM[prev]
                  ? 'improved'
                  : SEVERITY_NUM[level as string] > SEVERITY_NUM[prev]
                  ? 'worsened'
                  : 'same'
              ]
            : null;
          const flag = (flags as any)[condition];
          return (
            <View key={condition} style={styles.severityCard}>
              <Text style={styles.cardLabel}>{CONDITION_LABELS[condition] ?? condition}</Text>
              <View style={[styles.severityPill, { backgroundColor: meta.bg }]}>
                <Text style={[styles.severityPillText, { color: meta.color }]}>
                  {severityLabel(level as string, (wsi as Record<string, number | null>)[condition])}
                </Text>
              </View>
              {delta && (
                <View style={styles.deltaRow}>
                  <delta.icon size={12} color={delta.color} />
                  <Text style={[styles.deltaText, { color: delta.color }]}>{delta.label}</Text>
                </View>
              )}
              {flag && <Text style={styles.flag}>{flag}</Text>}
            </View>
          );
        })}
      </View>

      {Object.keys(severityToShow).length > 0 && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Severity Overview</Text>
          <View style={{ marginTop: 10, gap: 12 }}>
            {Object.entries(severityToShow).map(([condition, level]) => (
              <SeverityBar
                key={condition}
                condition={condition}
                level={level as string}
                wsi={(wsi as Record<string, number | null>)[condition]}
              />
            ))}
          </View>
        </View>
      )}

      <SeverityGuideCard />

      {mlDetections && (
        <View style={styles.card}>
          <TouchableOpacity
            style={styles.detailsToggle}
            onPress={() => {
              LayoutAnimation.easeInEaseOut();
              setShowDetails((v) => !v);
            }}
            accessibilityRole="button"
            accessibilityState={{ expanded: showDetails }}
            accessibilityLabel={showDetails ? 'Hide detected features' : 'Show detected features'}
          >
            <Text style={styles.cardTitle}>Detected Features</Text>
            {showDetails ? <ChevronUp size={18} color="#9ca3af" /> : <ChevronDown size={18} color="#9ca3af" />}
          </TouchableOpacity>
          {showDetails && (
            <View style={{ marginTop: 10 }}>
              {mlDetections.acne_lesion_types && Object.keys(mlDetections.acne_lesion_types).length > 0 && (
                <View style={{ marginBottom: 10 }}>
                  <Text style={styles.subLabel}>Acne lesion types</Text>
                  <View style={styles.badgeRow}>
                    {Object.entries(mlDetections.acne_lesion_types).map(([type, count]) => (
                      <View key={type} style={styles.brandBadge}>
                        <Text style={styles.brandBadgeText}>{type}: {count}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              )}
              {mlDetections.skin_problem_counts && (
                <View>
                  <Text style={styles.subLabel}>Skin feature counts</Text>
                  <View style={styles.badgeRow}>
                    {Object.entries(mlDetections.skin_problem_counts)
                      .filter(([, count]) => (count as number) > 0)
                      .map(([feature, count]) => (
                        <View key={feature} style={styles.grayBadge}>
                          <Text style={styles.grayBadgeText}>{feature.replace(/-/g, ' ')}: {count}</Text>
                        </View>
                      ))}
                  </View>
                </View>
              )}
            </View>
          )}
        </View>
      )}

      <Text style={styles.sectionTitle}>Recommendations</Text>
      {recommendationsToShow.map(([condition, rec]: [string, any]) => {
        const RecIcon = REC_TYPE_ICON[rec.type] ?? Pill;
        return (
          <View key={condition} style={styles.recCard}>
            <View style={styles.recHeaderRow}>
              <Text style={styles.recCondition}>{CONDITION_LABELS[condition] ?? condition}</Text>
              <View style={styles.recBadgeRow}>
                {rec.escalated && (
                  <View style={styles.escalatedBadge}>
                    <ArrowUpCircle size={11} color="#d97706" />
                    <Text style={styles.escalatedBadgeText}>Escalated</Text>
                  </View>
                )}
                <View style={styles.grayBadge}>
                  <RecIcon size={11} color="#4b5563" />
                  <Text style={styles.grayBadgeText}>{rec.type}</Text>
                </View>
              </View>
            </View>
            {rec.escalated && (
              <Text style={styles.escalated}>Previous remedies haven't helped, so this was bumped up a tier.</Text>
            )}
            {rec.patient_guidance ? (
              <View style={styles.guidanceBanner}>
                <AlertTriangle size={14} color="#92400e" style={{ marginTop: 1 }} />
                <Text style={styles.guidanceBannerText}>{rec.patient_guidance}</Text>
              </View>
            ) : null}
            {rec.examples?.map((ex: string) => (
              <Text key={ex} style={styles.recExample}>• {ex}</Text>
            ))}
            {rec.how_to ? <Text style={styles.howTo}>{rec.how_to}</Text> : null}
            {rec.duration_weeks ? <Text style={styles.duration}>Duration: {rec.duration_weeks} weeks</Text> : null}
            {rec.type === 'Referral' && (
              <TouchableOpacity
                style={styles.bookButton}
                onPress={() => navigation.navigate('Appointments')}
                accessibilityRole="button"
                accessibilityLabel="Book Appointment"
              >
                <CalendarClock size={14} color="#fff" />
                <Text style={styles.bookButtonText}>Book Appointment</Text>
              </TouchableOpacity>
            )}
          </View>
        );
      })}

      <Text style={styles.sectionTitle}>About your conditions</Text>
      {recommendationsToShow.map(([condition]) => {
        const info = education.find((e) => e._id === condition);
        return info ? <AboutConditionCard key={condition} condition={condition} info={info} /> : null;
      })}

      {isPatient && <PatientNoteCard sessionId={result.session_id} />}

      <Text style={styles.disclaimer}>{(recommendations as any).disclaimer}</Text>

      <View style={styles.ctaRow}>
        <TouchableOpacity
          style={styles.button}
          onPress={() => (isPatient ? navigation.navigate('MainTabs', { screen: 'Analyze' }) : navigation.navigate('Analyze'))}
          accessibilityRole="button"
          accessibilityLabel="New Analysis"
        >
          <Text style={styles.buttonText}>New Analysis</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.secondaryButton}
          onPress={() => (isPatient ? navigation.navigate('MainTabs', { screen: 'Progress' }) : navigation.navigate('Progress'))}
          accessibilityRole="button"
          accessibilityLabel="View Progress"
        >
          <Text style={styles.secondaryButtonText}>View Progress</Text>
        </TouchableOpacity>
      </View>
      <TouchableOpacity
        style={styles.shareButton}
        onPress={() => {
          const lines = Object.entries(severityToShow).map(([condition, level]) => `${condition}: ${level}`);
          const message = `My ClearSkin AI skin analysis${skinScore != null ? ` — Skin Health Score ${skinScore}/100` : ''}\n${lines.join(', ')}`;
          Share.share({ message }).catch(() => {});
        }}
        accessibilityRole="button"
        accessibilityLabel="Share Result"
      >
        <Share2 size={15} color="#0d9488" />
        <Text style={styles.shareButtonText}>Share Result</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f9fafb' },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' },
  title: { fontSize: 22, fontWeight: '700', color: COLORS.heading },
  modelBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#ccfbf1', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10 },
  modelBadgeText: { fontSize: 11, color: COLORS.teal, fontWeight: '600' },
  filterLabel: { fontSize: 14, fontWeight: '600', color: '#374151', marginBottom: 10 },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  chip: { borderWidth: 1, borderColor: '#d1d5db', borderRadius: 20, paddingVertical: 8, paddingHorizontal: 14, backgroundColor: '#fff' },
  chipActive: { backgroundColor: '#ccfbf1', borderColor: COLORS.teal },
  chipText: { fontSize: 13, color: '#4b5563' },
  chipTextActive: { color: COLORS.teal, fontWeight: '600' },
  alertBanner: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderRadius: 14, padding: 14, marginBottom: 16 },
  alertWarning: { backgroundColor: '#fffbeb' },
  alertInfo: { backgroundColor: '#f0fdfa' },
  alertText: { fontSize: 13, fontWeight: '500' },
  alertTextWarning: { color: '#92400e' },
  alertTextInfo: { color: '#0f766e' },
  alertFootnote: { fontSize: 11, color: COLORS.mutedGray, marginTop: 4, lineHeight: 15 },
  hero: { backgroundColor: '#0f766e', borderRadius: 16, padding: 20, marginBottom: 16 },
  heroLabel: { color: 'rgba(255,255,255,0.7)', fontSize: 11, fontWeight: '700', letterSpacing: 0.5 },
  heroRow: { flexDirection: 'row', alignItems: 'baseline', marginTop: 6 },
  heroScore: { color: '#fff', fontSize: 44, fontWeight: '700' },
  heroOutOf: { color: 'rgba(255,255,255,0.6)', fontSize: 14, marginLeft: 6 },
  heroFooterRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginTop: 8 },
  heroPill: { alignSelf: 'flex-start', backgroundColor: 'rgba(255,255,255,0.15)', borderRadius: 20, paddingHorizontal: 10, paddingVertical: 4 },
  heroPillText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  heroDelta: { fontSize: 12, fontWeight: '600' },
  card: { backgroundColor: '#fff', borderRadius: 14, padding: 16, borderWidth: 1, borderColor: COLORS.border, marginBottom: 16, alignItems: 'center' },
  cardTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', marginBottom: 4 },
  cardTitle: { fontSize: 15, fontWeight: '700', color: COLORS.heading },
  cardSubtitle: { fontSize: 11, color: COLORS.mutedGray, marginBottom: 12, alignSelf: 'flex-start' },
  photoWrap: { width: '100%', borderRadius: 12, overflow: 'hidden', backgroundColor: COLORS.divider },
  detectionChip: { position: 'absolute', top: -18, left: 0, paddingHorizontal: 4, paddingVertical: 1, borderRadius: 3 },
  detectionChipText: { color: '#fff', fontSize: 9, fontWeight: '700' },
  overlayChipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  overlayChipsLabel: { fontSize: 11, color: COLORS.mutedGray },
  overlayChip: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: COLORS.divider, borderRadius: 20, paddingHorizontal: 9, paddingVertical: 4 },
  overlayChipDot: { width: 7, height: 7, borderRadius: 4 },
  overlayChipText: { fontSize: 11, fontWeight: '600', color: '#4b5563' },
  detectionCount: { fontSize: 11, color: COLORS.mutedGray, marginTop: 10 },
  legendRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'center', marginTop: 6 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { fontSize: 11, color: COLORS.secondaryText },
  compareImage: { width: '100%', height: 260, borderRadius: 12, backgroundColor: COLORS.divider },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 16 },
  severityCard: { flexBasis: '47%', flexGrow: 1, backgroundColor: '#fff', borderRadius: 12, padding: 12, borderWidth: 1, borderColor: COLORS.border },
  cardLabel: { fontSize: 12, color: COLORS.secondaryText, marginBottom: 6 },
  severityPill: { alignSelf: 'flex-start', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, marginBottom: 4 },
  severityPillText: { fontSize: 12, fontWeight: '700' },
  deltaRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  deltaText: { fontSize: 11, fontWeight: '600', textTransform: 'capitalize' },
  flag: { fontSize: 11, color: '#d97706', marginTop: 4 },
  severityBarRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  severityBarLabel: { width: 90, fontSize: 13, color: '#374151' },
  severityBarTrack: { flex: 1, height: 10, backgroundColor: COLORS.border, borderRadius: 5, overflow: 'hidden' },
  severityBarFill: { height: '100%', borderRadius: 5 },
  detailsToggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%' },
  subLabel: { fontSize: 12, fontWeight: '600', color: COLORS.secondaryText, marginBottom: 6 },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  brandBadge: { backgroundColor: '#ccfbf1', borderRadius: 20, paddingHorizontal: 9, paddingVertical: 4 },
  brandBadgeText: { fontSize: 11, color: COLORS.teal, fontWeight: '600' },
  grayBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: COLORS.border, borderRadius: 20, paddingHorizontal: 9, paddingVertical: 4 },
  grayBadgeText: { fontSize: 11, color: '#4b5563', fontWeight: '600' },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: COLORS.heading, marginTop: 4, marginBottom: 10 },
  recCard: { backgroundColor: '#fff', borderRadius: 12, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: COLORS.border },
  recHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4, flexWrap: 'wrap', gap: 6 },
  recCondition: { fontWeight: '600', color: COLORS.heading },
  recBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  escalatedBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#fef3c7', borderRadius: 20, paddingHorizontal: 8, paddingVertical: 4 },
  escalatedBadgeText: { fontSize: 11, color: '#d97706', fontWeight: '600' },
  escalated: { fontSize: 11, color: '#d97706', marginBottom: 4 },
  recExample: { fontSize: 13, color: '#4b5563', marginTop: 2 },
  howTo: { fontSize: 12, color: COLORS.mutedGray, marginTop: 6, lineHeight: 17 },
  duration: { fontSize: 11, color: COLORS.mutedGray, marginTop: 6 },
  guidanceBanner: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 10,
    padding: 10,
    marginBottom: 8,
  },
  guidanceBannerText: { flex: 1, fontSize: 12, color: '#92400e', lineHeight: 17 },
  bookButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.teal,
    borderRadius: 8,
    paddingVertical: 9,
    marginTop: 10,
  },
  bookButtonText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  aboutHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  aboutLabel: { fontSize: 10, fontWeight: '700', color: COLORS.mutedGray, textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 2 },
  aboutText: { fontSize: 13, color: '#4b5563', lineHeight: 18 },
  disclaimer: { fontSize: 11, color: COLORS.mutedGray, fontStyle: 'italic', marginTop: 12, marginBottom: 20 },
  ctaRow: { flexDirection: 'row', gap: 10, marginBottom: 20 },
  button: { flex: 1, backgroundColor: COLORS.teal, borderRadius: 10, paddingVertical: 14, alignItems: 'center' },
  buttonText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  secondaryButton: { flex: 1, borderWidth: 1, borderColor: COLORS.teal, borderRadius: 10, paddingVertical: 14, alignItems: 'center' },
  secondaryButtonText: { color: COLORS.teal, fontWeight: '700', fontSize: 15 },
  noteHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', width: '100%' },
  noteAction: { fontSize: 12, fontWeight: '600', color: COLORS.teal },
  noteInput: { borderWidth: 1, borderColor: COLORS.divider, borderRadius: 10, padding: 10, fontSize: 13, color: COLORS.heading, textAlignVertical: 'top', minHeight: 70 },
  noteSave: { fontSize: 13, fontWeight: '700', color: COLORS.teal },
  noteCancel: { fontSize: 13, fontWeight: '600', color: COLORS.mutedGray },
  noteText: { flex: 1, fontSize: 13, color: '#4b5563', marginTop: 8 },
  shareButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1, borderColor: COLORS.divider, borderRadius: 10, paddingVertical: 12, marginBottom: 30 },
  shareButtonText: { color: COLORS.teal, fontWeight: '600', fontSize: 13 },
});
