'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Navigation } from '@/components/layout/Navigation';
import { Header } from '@/components/layout/Header';
import { UniverseForm } from '@/components/universe/UniverseForm';
import { Spinner } from '@/components/ui/Spinner';
import { Button } from '@/components/ui/Button';
import { saveUniverse } from '@/lib/storage';
import type { Universe } from '@/lib/types';
import { requestGeneration } from '@/lib/generation-client';
import { generationErrorMessage } from '@/components/ui/GenerationErrorBanner';

interface GeneratedUniverse {
  world_overview: string;
  creation_myth: string;
  themes: string[];
  prophecy_hooks: string[];
  current_conflict: string;
}

export default function UniverseNewPage() {
  const router = useRouter();
  const [step, setStep] = useState<'form' | 'loading' | 'review' | 'failed'>('form');
  const [genError, setGenError] = useState('');
  const [formData, setFormData] = useState<Partial<Universe>>({});
  const [generated, setGenerated] = useState<GeneratedUniverse | null>(null);
  const [loadingText, setLoadingText] = useState('Preparing your production...');

  const cinemaTexts = [
    'Preparing your production...',
    'Building the creative foundation...',
    'Mapping the first story beats...',
    'Organizing characters and worlds...',
    'Defining the production deliverables...',
    'Opening the studio floor...',
  ];

  const handleFormSubmit = async (data: Omit<Universe, 'id' | 'created_at' | 'updated_at' | 'world_overview' | 'creation_myth' | 'themes' | 'prophecy_hooks'>) => {
    setFormData(data);
    setStep('loading');

    let idx = 0;
    const interval = setInterval(() => {
      idx = (idx + 1) % cinemaTexts.length;
      setLoadingText(cinemaTexts[idx]);
    }, 1500);

    try {
      const result = await requestGeneration<GeneratedUniverse>(
        '/api/generate/universe',
        data,
        d => (typeof d.world_overview === 'string' && d.world_overview.trim() && typeof d.creation_myth === 'string'
          ? {
              world_overview: d.world_overview,
              creation_myth: d.creation_myth,
              themes: Array.isArray(d.themes) ? d.themes.filter((t): t is string => typeof t === 'string') : [],
              prophecy_hooks: Array.isArray(d.prophecy_hooks) ? d.prophecy_hooks.filter((t): t is string => typeof t === 'string') : [],
              current_conflict: typeof d.current_conflict === 'string' ? d.current_conflict : '',
            }
          : undefined),
        'world foundation',
      );
      setGenerated(result);
      setStep('review');
    } catch (err) {
      // No placeholder foundation: say what failed and let the creator retry or continue without AI.
      setGenError(generationErrorMessage(err));
      setStep('failed');
    } finally {
      clearInterval(interval);
    }
  };

  /** Save the creator's own form data with an empty foundation they can write themselves. */
  const handleSaveWithoutAi = () => {
    setGenerated({ world_overview: '', creation_myth: '', themes: [], prophecy_hooks: [], current_conflict: formData.current_conflict ?? '' });
    setStep('review');
  };

  const handleSave = () => {
    if (!generated || !formData) return;
    const id = crypto.randomUUID();
    const universe: Universe = {
      id,
      name: formData.name ?? '',
      production_type: formData.production_type ?? 'novel',
      template_sections: formData.template_sections ?? [],
      target_deliverables: formData.target_deliverables ?? [],
      concept: formData.concept ?? '',
      genre: formData.genre ?? '',
      tone: formData.tone ?? '',
      era: formData.era ?? '',
      tech_level: formData.tech_level ?? '',
      magic_system: formData.magic_system ?? '',
      current_conflict: formData.current_conflict ?? generated.current_conflict,
      world_overview: generated.world_overview,
      creation_myth: generated.creation_myth,
      themes: generated.themes,
      prophecy_hooks: generated.prophecy_hooks,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    saveUniverse(universe);
    router.push(`/universe/${id}`);
  };

  return (
    <Navigation>
      <Header
        title="Start a Production"
        subtitle="Choose a format, define the vision, and open the studio floor"
      />
      <div className="max-w-3xl mx-auto px-6 py-8">
        {step === 'form' && (
          <div>
            <div className="mb-6 p-4 bg-[#0f0f1a] border border-[#c9a84c]/20 rounded-lg">
              <p className="text-gray-400 text-sm">
                Choose the kind of work you are building. Phoenix Creator Studio will prepare the right foundation, starter sections, and target deliverables for that production.
              </p>
            </div>
            <UniverseForm onSubmit={handleFormSubmit} />
          </div>
        )}

        {step === 'loading' && (
          <div className="flex flex-col items-center justify-center py-32">
            <Spinner size="lg" text={loadingText} />
            <p className="text-gray-600 text-xs mt-6 tracking-widest uppercase">
              Consulting the archive...
            </p>
          </div>
        )}

        {step === 'failed' && (
          <div data-testid="universe-generation-failed" className="space-y-4">
            <div role="alert" className="p-4 bg-amber-500/10 border border-amber-400/40 rounded-lg text-amber-100 text-sm">
              <p className="font-bold mb-1">The AI world foundation could not be generated</p>
              <p>{genError}</p>
            </div>
            <div className="flex gap-3 flex-wrap">
              <Button variant="gold" onClick={() => formData && handleFormSubmit(formData as Parameters<typeof handleFormSubmit>[0])}>Try again</Button>
              <Button variant="secondary" onClick={handleSaveWithoutAi}>Continue without AI</Button>
              <Button variant="ghost" onClick={() => setStep('form')}>← Back to Form</Button>
            </div>
          </div>
        )}

        {step === 'review' && generated && (
          <div className="space-y-6">
            <div className="p-4 bg-[#c9a84c]/5 border border-[#c9a84c]/30 rounded-lg">
              {generated.world_overview ? (
                <>
                  <p className="text-[#c9a84c] text-sm font-medium mb-1">Production Foundation Ready</p>
                  <p className="text-gray-400 text-sm">Review the AI-generated foundation, then open your Project Bible.</p>
                </>
              ) : (
                <>
                  <p className="text-[#c9a84c] text-sm font-medium mb-1">No AI foundation</p>
                  <p className="text-gray-400 text-sm">Nothing was generated. Your project will be saved with your own details and empty foundation sections you can write yourself.</p>
                </>
              )}
            </div>

            <Section title="🌍 World Overview" content={generated.world_overview} />
            <Section title="📜 Creation Myth" content={generated.creation_myth} />

            <div className="bg-[#0f0f1a] border border-[#c9a84c]/20 rounded-lg p-4">
              <h3 className="text-sm font-bold text-[#c9a84c] mb-3">🎭 Core Themes</h3>
              <div className="flex flex-wrap gap-2">
                {generated.themes.map((t, i) => (
                  <span key={i} className="text-sm bg-purple-900/20 border border-purple-500/20 rounded px-3 py-1 text-purple-300">{t}</span>
                ))}
              </div>
            </div>

            <div className="bg-[#0f0f1a] border border-[#c9a84c]/20 rounded-lg p-4">
              <h3 className="text-sm font-bold text-[#c9a84c] mb-3">🔮 Prophecy Hooks</h3>
              <ul className="space-y-2">
                {generated.prophecy_hooks.map((p, i) => (
                  <li key={i} className="text-gray-300 text-sm flex gap-2">
                    <span className="text-[#c9a84c]/50 mt-0.5">◆</span>
                    {p}
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex gap-3 pt-4">
              <Button variant="gold" size="lg" onClick={handleSave}>
                Save & Open Project Bible
              </Button>
              <Button variant="ghost" onClick={() => setStep('form')}>
                ← Back to Form
              </Button>
            </div>
          </div>
        )}
      </div>
    </Navigation>
  );
}

function Section({ title, content }: { title: string; content: string }) {
  return (
    <div className="bg-[#0f0f1a] border border-[#c9a84c]/20 rounded-lg p-4">
      <h3 className="text-sm font-bold text-[#c9a84c] mb-2">{title}</h3>
      <p className="text-gray-300 text-sm leading-relaxed whitespace-pre-line">{content || <span className="text-gray-600 italic">Not written yet</span>}</p>
    </div>
  );
}
