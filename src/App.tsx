import React, { useState } from 'react';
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
  INITIAL_WHOOP_HISTORY,
  INITIAL_WORKOUTS,
} from './data/mockData';
import { AnalyticsPage } from './components/AnalyticsPage';
import { CoachPage } from './components/CoachPage';
import { CockpitPage } from './components/CockpitPage';
import { OverviewPage } from './components/OverviewPage';
import { PlanPage } from './components/PlanPage';
import { SettingsPage } from './components/SettingsPage';
import type {
  CoachMessage,
  IntegrationState,
  NavTab,
  RideActivity,
  RiderProfile,
  StructuredWorkout,
} from './types/cycling';

const NAV_ITEMS: Array<{ id: NavTab; label: string; shortLabel: string; icon: React.ReactNode }> = [
  { id: 'overview', label: 'Übersicht', shortLabel: 'Heute', icon: <LayoutDashboard size={18} /> },
  { id: 'cockpit', label: 'Live-Ride', shortLabel: 'Fahren', icon: <Gauge size={18} /> },
  { id: 'coach', label: 'Gemini Coach', shortLabel: 'Coach', icon: <Sparkles size={18} /> },
  { id: 'plan', label: 'Trainingsplan', shortLabel: 'Plan', icon: <Calendar size={18} /> },
  { id: 'analytics', label: 'Statistiken', shortLabel: 'Stats', icon: <BarChart3 size={18} /> },
  { id: 'settings', label: 'Einstellungen', shortLabel: 'Setup', icon: <Settings size={18} /> },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [profile, setProfile] = useState<RiderProfile>(DEFAULT_RIDER_PROFILE);
  const [workouts, setWorkouts] = useState<StructuredWorkout[]>(INITIAL_WORKOUTS);
  const [activeWorkout, setActiveWorkout] = useState<StructuredWorkout>(INITIAL_WORKOUTS[0]);
  const [activities, setActivities] = useState<RideActivity[]>(INITIAL_ACTIVITIES);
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
    setActivities((prev) => {
      const exists = prev.some((a) => a.id === activity.id);
      if (exists) {
        return prev.map((a) => (a.id === activity.id ? activity : a));
      }
      return [activity, ...prev];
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
                <div className="trainer-pill-sub">FTP {profile.ftp} W · Whoop 88 %</div>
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
            FTP {profile.ftp} W
          </button>
        </header>

        <main className="page-content">
          {activeTab === 'overview' && (
            <OverviewPage
              profile={profile}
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
            />
          )}

          {activeTab === 'coach' && (
            <CoachPage
              profile={profile}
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
              workouts={workouts}
              onStartWorkout={handleStartWorkout}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'analytics' && (
            <AnalyticsPage
              profile={profile}
              whoopHistory={INITIAL_WHOOP_HISTORY}
              activities={activities}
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
