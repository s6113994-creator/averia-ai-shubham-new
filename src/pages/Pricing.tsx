import { motion } from 'framer-motion';
import { Check, Crown, Zap, Shield, ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Layout } from '@/components/layout/Layout';
import { useAuth } from '@/hooks/useAuth';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { UPIPaymentModal } from '@/components/UPIPaymentModal';
import { SUBSCRIPTION_PLANS, type SubscriptionPlan } from '@/lib/subscriptionPlans';

export default function Pricing() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [showPayment, setShowPayment] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlan | null>(null);

  const handleSelectPlan = (plan: SubscriptionPlan) => {
    if (plan.id === 'free') {
      if (!user) {
        navigate('/auth?mode=signup');
      } else {
        toast.success('You already have access to the Free plan!');
      }
      return;
    }

    if (!user) {
      toast.error('Please sign in to upgrade');
      navigate('/auth');
      return;
    }

    setSelectedPlan(plan);
    setShowPayment(true);
  };

  return (
    <Layout>
      <div className="container mx-auto px-3 sm:px-6 py-4 sm:py-10">
        {user && (
          <div className="flex items-center gap-3 mb-4 h-12 pl-12 md:pl-0">
            <Button variant="ghost" size="icon" data-compact-pill onClick={() => navigate(-1)} className="h-9 w-9 rounded-full">
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <h1 className="font-heading text-lg font-semibold">Plans &amp; Upgrade</h1>
          </div>
        )}

        {/* Header */}
        <div className="text-center mb-10 sm:mb-12">
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
          >
            <span className="inline-flex items-center gap-2 px-3.5 py-1.5 bg-white/[0.06] border border-white/[0.1] rounded-full mb-4">
              <Crown className="h-3.5 w-3.5 text-foreground" />
              <span className="text-xs font-medium">Averia Membership</span>
            </span>
            <h2 className="font-heading text-3xl md:text-5xl font-bold mb-3">
              Choose Your <span className="gradient-text">Plan</span>
            </h2>
            <p className="text-muted-foreground text-sm sm:text-base max-w-2xl mx-auto">
              Start free or unlock unlimited Gemini-powered verification, Agentic builds, and higher Trade &amp; Joint Brain limits.
            </p>
          </motion.div>
        </div>

        {/* Pricing Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5 max-w-7xl mx-auto">
          {SUBSCRIPTION_PLANS.map((plan, i) => {
            const isPopular = plan.id === 'pro';
            const ctaLabel =
              plan.id === 'free'
                ? 'Current / Free'
                : plan.id === 'starter'
                  ? 'Choose Starter'
                  : plan.id === 'pro'
                    ? 'Upgrade to Pro'
                    : 'Get Enterprise';
            return (
              <motion.div
                key={plan.id}
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.06 }}
                className={`relative flex flex-col rounded-2xl border p-6 transition-all ${
                  isPopular
                    ? 'border-white/40 bg-white/[0.07] shadow-2xl'
                    : 'border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.05]'
                }`}
              >
                {plan.badge && (
                  <div className="mb-3">
                    <span className={`inline-flex items-center px-3 py-1 rounded-full text-[11px] font-semibold ${
                      isPopular ? '!bg-white !text-black' : 'bg-white/[0.1] text-foreground'
                    }`}>
                      {plan.badge}
                    </span>
                  </div>
                )}

                <div className="mb-5">
                  <h3 className="font-heading text-xl font-bold mb-1">{plan.name}</h3>
                  <div className="flex items-baseline gap-1 mt-3">
                    <span className="font-heading text-3xl sm:text-4xl font-bold tabular-nums">
                      {plan.price === 0 ? 'Free' : `₹${plan.price}`}
                    </span>
                    {plan.price > 0 && (
                      <span className="text-xs text-muted-foreground">{plan.period}</span>
                    )}
                  </div>
                </div>

                <ul className="space-y-2.5 mb-6 flex-1">
                  {plan.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-2.5 text-sm">
                      <Check className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                      <span className="text-foreground/90 leading-snug">{feature}</span>
                    </li>
                  ))}
                </ul>

                <button
                  type="button"
                  data-compact-pill
                  data-active={isPopular ? 'true' : undefined}
                  onClick={() => handleSelectPlan(plan)}
                  className={`w-full h-10 rounded-full text-sm font-semibold transition active:scale-95 ${
                    isPopular
                      ? '!bg-white !text-black shadow-sm hover:opacity-95'
                      : 'bg-white/[0.08] text-foreground hover:bg-white/[0.15]'
                  }`}
                >
                  {ctaLabel}
                </button>
              </motion.div>
            );
          })}
        </div>

        {/* Features Comparison */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="mt-16 max-w-4xl mx-auto"
        >
          <h2 className="font-heading text-2xl font-bold text-center mb-8">
            Why <span className="gradient-text">Upgrade</span> to Pro?
          </h2>

          <div className="grid sm:grid-cols-3 gap-4">
            {[
              {
                icon: Zap,
                title: 'Unlimited Verifications',
                desc: 'Full 10-rule, 10-subagent media and news fact-checking.',
              },
              {
                icon: Shield,
                title: 'Deepfake & AI Forensics',
                desc: 'Inspect images, videos, URLs, and viral clips inside Averia Intelligence.',
              },
              {
                icon: Crown,
                title: 'Zero Fee & Joint Access',
                desc: 'Unlock expanded Trade slots, Joint Brain seats, and priority speeds.',
              },
            ].map((feature) => (
              <div key={feature.title} className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-5 text-center">
                <div className="w-10 h-10 rounded-xl bg-white/[0.07] flex items-center justify-center mx-auto mb-3">
                  <feature.icon className="h-5 w-5 text-foreground" />
                </div>
                <h4 className="font-heading font-semibold mb-1.5 text-sm">{feature.title}</h4>
                <p className="text-muted-foreground text-xs leading-relaxed">{feature.desc}</p>
              </div>
            ))}
          </div>
        </motion.div>

        {/* FAQ */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="mt-14 max-w-3xl mx-auto pb-8"
        >
          <h2 className="font-heading text-2xl font-bold text-center mb-6">
            Frequently Asked Questions
          </h2>

          <div className="grid sm:grid-cols-2 gap-3">
            {[
              {
                q: 'Can I earn Pro without paying?',
                a: 'Yes — reach 500 ATS through verified public contributions to unlock one month of Pro free.',
              },
              {
                q: 'What payment methods are accepted?',
                a: 'We accept UPI payments (GPay, PhonePe, Paytm, etc.) verified directly by our backend ledger.',
              },
              {
                q: 'How accurate is Averia Intelligence?',
                a: 'Every verification runs across deterministic URL/source checks and our 10-subagent consensus pipeline.',
              },
              {
                q: 'Can I cancel or switch anytime?',
                a: 'Yes — your active tier remains available through the end of your current billing window.',
              },
            ].map((faq) => (
              <div key={faq.q} className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-5">
                <h4 className="font-heading font-semibold text-sm mb-1.5">{faq.q}</h4>
                <p className="text-muted-foreground text-xs leading-relaxed">{faq.a}</p>
              </div>
            ))}
          </div>
        </motion.div>
      </div>

      {/* UPI Payment Modal */}
      <UPIPaymentModal
        open={showPayment}
        onOpenChange={setShowPayment}
        planName={selectedPlan?.name || 'Pro'}
        amount={selectedPlan?.price || 499}
      />
    </Layout>
  );
}
