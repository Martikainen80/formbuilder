import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Calendar,
  Gauge,
  LayoutDashboard,
  Settings,
  Sparkles,
} from 'lucide-react';
import {
  DEFAULT_RIDER_PROFILE,
  INITIAL_ACTIVITIES,
  INITIAL_COACH_MESSAGES,
  INITIAL_SEASON_EVENTS,
  INITIAL_SEASON_PLAN,
  INITIAL_WHOOP_HISTORY,
  INITIAL_WORKOUTS,
} from './data/mockData';
import { AnalyticsPage } from './components/AnalyticsPage';
import { CoachPage } from './components/CoachPage';
import { CockpitPage } from './components/CockpitPage';
import { OverviewPage } from './components/OverviewPage';
import { PlanPage } from './components/PlanPage';
import { SettingsPage } from './components/SettingsPage';
import { calculatePmcAndForm } from './services/fitness/pmcEngine';
import type {
  CoachMessage,
  IntegrationState,
  NavTab,
  RideActivity,
  RiderProfile,
  SeasonEvent,
  SeasonPlan,
  StructuredWorkout,
} from './types/cycling';

const NAV_ITEMS: Array<{ id: NavTab; label: string; shortLabel: string; icon: React.ReactNode }> = [
  { id: 'overview', label: 'Übersicht', shortLabel: 'Heute', icon: <LayoutDashboard size={18} /> },
  { id: 'cockpit', label: 'Live-Ride', shortLabel: 'Fahren', icon: <Gauge size={18} /> },
  { id: 'coach', label: 'Gemini Coach', shortLabel: 'Coach', icon: <Sparkles size={18} /> },
  { id: 'plan', label: 'Saison & Plan', shortLabel: 'Plan', icon: <Calendar size={18} /> },
  { id: 'analytics', label: 'Statistiken', shortLabel: 'Stats', icon: <BarChart3 size={18} /> },
  { id: 'settings', label: 'Einstellungen', shortLabel: 'Setup', icon: <Settings size={18} /> },
];

function loadSaved<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [profile, setProfile] = useState<RiderProfile>(() => ({
    ...DEFAULT_RIDER_PROFILE,
    ...loadSaved<Partial<RiderProfile>>('fb_profile', {}),
    powerBests: {
      ...DEFAULT_RIDER_PROFILE.powerBests,
      ...(loadSaved<Partial<RiderProfile>>('fb_profile', {}).powerBests ?? {}),
    },
  }));
  const [seasonPlan, setSeasonPlan] = useState<SeasonPlan>(() =>
    loadSaved('fb_season_plan', INITIAL_SEASON_PLAN)
  );
  const [seasonEvents, setSeasonEvents] = useState<SeasonEvent[]>(() =>
    loadSaved('fb_season_events', INITIAL_SEASON_EVENTS)
  );
  const [workouts, setWorkouts] = useState<StructuredWorkout[]>(INITIAL_WORKOUTS);
  const [activeWorkout, setActiveWorkout] = useState<StructuredWorkout>(INITIAL_WORKOUTS[0]);
  const [activities, setActivities] = useState<RideActivity[]>(() =>
    loadSaved('fb_activities', INITIAL_ACTIVITIES)
  );
  const [coachMessages, setCoachMessages] = useState<CoachMessage[]>(INITIAL_COACH_MESSAGES);
  const [trainerLabel, setTrainerLabel] = useState<string>('Simulator aktiv');
  const [trainerConnected, setTrainerConnected] = useState<boolean>(false);
  const [integrations, setIntegrations] = useState<IntegrationState>({
    firebaseConnected: false,
    vertexAiConnected: false,
    whoopConnected: true,
    stravaConnected: true,
    mapboxToken: (import.meta.env.VITE_MAPBOX_TOKEN as string) || '',
  });

  // Persist user customizations locally across sessions
  useEffect(() => {
    try {
      localStorage.setItem('fb_profile', JSON.stringify(profile));
      localStorage.setItem('fb_season_plan', JSON.stringify(seasonPlan));
      localStorage.setItem('fb_season_events', JSON.stringify(seasonEvents));
      localStorage.setItem('fb_activities', JSON.stringify(activities));
    } catch {
      // Ignore storage quota errors
    }
  }, [profile, seasonPlan, seasonEvents, activities]);

  // Live PMC Form & Reverse Periodization computation
  const latestWhoop = INITIAL_WHOOP_HISTORY[INITIAL_WHOOP_HISTORY.length - 1];
  const { series: pmcSeries, summary: formSummary, timeline } = useMemo(
    () => calculatePmcAndForm(seasonPlan, seasonEvents, activities, latestWhoop),
    [seasonPlan, seasonEvents, activities, latestWhoop]
  );

  const handleStartWorkout = (workout: StructuredWorkout) => {
    setActiveWorkout(workout);
    setActiveTab('cockpit');
  };

  const handleApplyCoachWorkout = (workout: StructuredWorkout, startImmediately?: boolean) => {
    setWorkouts((prev) => [workout, ...prev.filter((w) => w.id !== workout.id)]);
    setActiveWorkout(workout);
    if (startImmediately) {
      setActiveTab('cockpit');
    }
  };

  const handleSaveActivity = (activity: RideActivity) => {
    const enriched: RideActivity = {
      ...activity,
      isoDate: activity.isoDate ?? new Date().toISOString().slice(0, 10),
    };
    setActivities((prev) => {
      const exists = prev.some((a) => a.id === enriched.id);
      if (exists) {
        return prev.map((a) => (a.id === enriched.id ? enriched : a));
      }
      return [enriched, ...prev];
    });
  };

  const handleSyncStrava = (activityId: string) => {
    setActivities((prev) =>
      prev.map((a) =>
        a.id === activityId ? { ...a, stravaSynced: true, stravaActivityId: `strava-${Date.now()}` } : a
      )
    );
  };

  return (
    <div className="app-shell">
      {/* Desktop / iPad Landscape Sidebar */}
      <aside className="sidebar" aria-label="Hauptnavigation">
        <div className="brand">
          <div className="brand-mark">
            <Activity size={18} />
          </div>
          <div className="brand-text">
            <span className="brand-name">FormBuilder</span>
            <span className="brand-sub">Smart Indoor Cycling</span>
          </div>
        </div>

        <nav className="nav-list">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              id={`nav-${item.id}`}
              className={`nav-item ${activeTab === item.id ? 'active' : ''}`}
              onClick={() => setActiveTab(item.id)}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="trainer-pill">
            <div className="trainer-pill-left">
              <span className={`status-dot ${trainerConnected ? 'connected' : 'sim'}`} />
              <div style={{ minWidth: 0 }}>
                <div className="trainer-pill-name">{trainerLabel}</div>
                <div className="trainer-pill-sub">
                  Form {formSummary.formScore}/100 · CTL {formSummary.ctl}
                </div>
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="main-area">
        {/* Mobile Header (iPhone / iPad Portrait) */}
        <header className="mobile-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <div className="brand-mark" style={{ width: 28, height: 28 }}>
              <Activity size={15} />
            </div>
            <span className="brand-name">FormBuilder</span>
          </div>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => setActiveTab('settings')}
            aria-label="Einstellungen"
          >
            <Settings size={14} />
            Form {formSummary.formScore}
          </button>
        </header>

        <main className="page-content">
          {activeTab === 'overview' && (
            <OverviewPage
              profile={profile}
              seasonPlan={seasonPlan}
              formSummary={formSummary}
              whoopHistory={INITIAL_WHOOP_HISTORY}
              workouts={workouts}
              activities={activities}
              onStartWorkout={handleStartWorkout}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'cockpit' && (
            <CockpitPage
              profile={profile}
              activeWorkout={activeWorkout}
              workouts={workouts}
              mapboxToken={integrations.mapboxToken}
              trainerLabel={trainerLabel}
              trainerConnected={trainerConnected}
              onTrainerStateChange={(label, connected) => {
                setTrainerLabel(label);
                setTrainerConnected(connected);
              }}
              onSelectWorkout={setActiveWorkout}
              onSaveActivity={handleSaveActivity}
              onUpdateFtp={(newFtp) =>
                setProfile((prev) => ({
                  ...prev,
                  ftp: newFtp,
                  powerBests: { ...prev.powerBests, ftp: newFtp },
                }))
              }
            />
          )}

          {activeTab === 'coach' && (
            <CoachPage
              profile={profile}
              seasonPlan={seasonPlan}
              events={seasonEvents}
              formSummary={formSummary}
              whoopHistory={INITIAL_WHOOP_HISTORY}
              activities={activities}
              messages={coachMessages}
              onAddMessage={(msg) => setCoachMessages((prev) => [...prev, msg])}
              onApplyWorkout={handleApplyCoachWorkout}
            />
          )}

          {activeTab === 'plan' && (
            <PlanPage
              profile={profile}
              seasonPlan={seasonPlan}
              events={seasonEvents}
              timeline={timeline}
              pmcSeries={pmcSeries}
              formSummary={formSummary}
              workouts={workouts}
              onUpdateSeasonPlan={setSeasonPlan}
              onAddEvent={(evt) => setSeasonEvents((prev) => [...prev, evt])}
              onDeleteEvent={(id) => setSeasonEvents((prev) => prev.filter((e) => e.id !== id))}
              onStartWorkout={handleStartWorkout}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'analytics' && (
            <AnalyticsPage
              profile={profile}
              pmcSeries={pmcSeries}
              formSummary={formSummary}
              whoopHistory={INITIAL_WHOOP_HISTORY}
              activities={activities}
              onUpdateProfile={setProfile}
              onAdoptTierGoal={(goalStatement, targetFtp) =>
                setSeasonPlan((prev) => ({
                  ...prev,
                  focus: 'ftp',
                  goalStatement,
                  targetFtp,
                }))
              }
              onSyncStrava={handleSyncStrava}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsPage
              profile={profile}
              integrations={integrations}
              onUpdateProfile={setProfile}
              onUpdateIntegrations={setIntegrations}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <nav className="bottom-nav" aria-label="Mobile Navigation">
        {NAV_ITEMS.slice(0, 5).map((item) => (
          <button
            key={item.id}
            className={`bottom-nav-btn ${activeTab === item.id ? 'active' : ''}`}
            onClick={() => setActiveTab(item.id)}
          >
            {item.icon}
            <span>{item.shortLabel}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
