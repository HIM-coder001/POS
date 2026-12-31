import { Link, useInRouterContext, useLocation } from 'react-router-dom';
import { ArrowRight, CalendarDays } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import {
  PLAN_DEFINITIONS, TRIAL_DAYS, getTrialDaysLeft, isTrialActive,
} from '../lib/subscriptions';

const DAY_MS = 24 * 60 * 60 * 1000;

function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' });
}

function planLabel(planKey) {
  if (!planKey) return '';
  return PLAN_DEFINITIONS[planKey]?.name || planKey.charAt(0).toUpperCase() + planKey.slice(1);
}

function getNotice(settings) {
  const status = settings?.subscriptionStatus || 'none';
  const planName = planLabel(settings?.subscriptionPlan);
  const trialActive = isTrialActive(settings);
  const trialEndsAt = settings?.subscriptionTrialEndsAt || settings?.subscriptionExpiresAt;
  const expiresAt = settings?.subscriptionExpiresAt || settings?.subscriptionTrialEndsAt;
  const trialDaysLeft = getTrialDaysLeft(settings);

  if (trialActive) {
    const endLabel = formatDate(trialEndsAt);
    return {
      tone: 'info',
      label: `Free trial · ${planName || 'Starter'}`,
      detail: `Ends ${endLabel} · ${trialDaysLeft} day${trialDaysLeft === 1 ? '' : 's'} left`,
      cta: 'Choose a plan',
      to: '/plans',
    };
  }

  if (status === 'active') {
    const endLabel = formatDate(expiresAt);
    const daysLeft = expiresAt
      ? Math.ceil((new Date(expiresAt).getTime() - Date.now()) / DAY_MS)
      : null;
    let detail = 'Active subscription';
    if (endLabel && daysLeft != null) {
      detail = daysLeft > 0
        ? `Ends ${endLabel} · ${daysLeft} day${daysLeft === 1 ? '' : 's'} left`
        : `Ended ${endLabel}`;
    }
    return {
      tone: daysLeft != null && daysLeft <= 0 ? 'warning' : 'active',
      label: `${planName || 'Your'} plan active`,
      detail,
      cta: 'Manage plan',
      to: '/plans',
    };
  }

  if (status === 'overdue') {
    const endLabel = formatDate(expiresAt);
    return {
      tone: 'danger',
      label: `${planName || 'Your'} subscription ended`,
      detail: endLabel ? `Ended ${endLabel} · Renew to restore access` : 'Renew to restore access',
      cta: 'Renew plan',
      to: '/plans',
    };
  }

  if (settings?.subscriptionTrialUsed) {
    const endLabel = formatDate(trialEndsAt);
    return {
      tone: 'warning',
      label: 'Free trial ended',
      detail: endLabel ? `Ended ${endLabel} · Choose a plan to continue` : 'Choose a plan to continue',
      cta: 'Choose a plan',
      to: '/plans',
    };
  }

  if (planName) {
    return {
      tone: 'neutral',
      label: `${planName} plan selected`,
      detail: `Start your ${TRIAL_DAYS}-day free trial from Plans`,
      cta: 'View plans',
      to: '/plans',
    };
  }

  return {
    tone: 'neutral',
    label: 'No active subscription',
    detail: `Start your ${TRIAL_DAYS}-day free trial to unlock your workspace`,
    cta: 'View plans',
    to: '/plans',
  };
}

const TONES = {
  info:   'border-primary/15 bg-tint/70 text-primary',
  active: 'border-primary/15 bg-tint/50 text-primary',
  warning:'border-amber-200 bg-amber-50 text-amber-800',
  danger: 'border-red-200 bg-red-50 text-red-700',
  neutral:'border-line bg-surface-low/70 text-muted',
};

function NoticeContent({ pathname }) {
  const { user } = useAuth();
  const { settings, loaded } = useSettings();

  if (pathname === '/plans' || !loaded) return null;

  const notice = getNotice(settings);
  const cta = user?.role === 'admin' ? notice.cta : 'View plans';

  return (
    <div
      role="status"
      aria-label="Subscription status"
      className={`border-t px-4 py-1.5 sm:px-6 xl:px-8 ${TONES[notice.tone] || TONES.neutral}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p className="flex min-w-0 items-center gap-1.5 text-[12px] leading-5">
          <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate font-semibold">{notice.label}</span>
          <span className="truncate font-normal opacity-80">· {notice.detail}</span>
        </p>
        <Link
          to={notice.to}
          className="inline-flex shrink-0 items-center gap-1 text-[12px] font-bold underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
        >
          {cta}
          <ArrowRight className="h-3 w-3" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}

function RoutedNotice() {
  const { pathname } = useLocation();
  return <NoticeContent pathname={pathname} />;
}

export default function SubscriptionNotice() {
  const inRouter = useInRouterContext();
  return inRouter ? <RoutedNotice /> : <NoticeContent pathname="" />;
}
