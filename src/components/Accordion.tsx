import { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { FaqItem } from '@/types';

/** Expandable question list. Buttons control their panels (aria-expanded / aria-controls). */
export function FaqAccordion({ items, defaultOpen = -1, className }: { items: FaqItem[]; defaultOpen?: number; className?: string }) {
  const [open, setOpen] = useState(defaultOpen);
  const base = useId();
  return (
    <div className={cn('divide-y divide-cream-300 rounded-3xl border border-cream-300 bg-cream-50 overflow-hidden', className)}>
      {items.map((f, i) => {
        const isOpen = open === i;
        const panelId = `${base}-p${i}`;
        return (
          <div key={f.question}>
            <h3>
              <button
                type="button"
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => setOpen(isOpen ? -1 : i)}
                className={cn('w-full flex items-start justify-between gap-4 px-5 sm:px-6 py-4 text-left transition-colors', isOpen ? 'bg-cream-100' : 'hover:bg-cream-100/70')}
              >
                <span className="font-display text-[17px] font-semibold text-charcoal-800 leading-snug">{f.question}</span>
                <ChevronDown size={18} className={cn('shrink-0 mt-1 text-primary-700 transition-transform duration-300', isOpen && 'rotate-180')} />
              </button>
            </h3>
            <div
              id={panelId}
              role="region"
              aria-hidden={!isOpen}
              className={cn('grid transition-[grid-template-rows] duration-300 ease-out', isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}
            >
              <div className="overflow-hidden">
                <p className="px-5 sm:px-6 pb-5 pt-1 text-sm text-charcoal-600 leading-relaxed whitespace-pre-line">{f.answer}</p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** schema.org FAQPage data for search engines. */
// eslint-disable-next-line react-refresh/only-export-components
export function faqJsonLd(items: FaqItem[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map((f) => ({ '@type': 'Question', name: f.question, acceptedAnswer: { '@type': 'Answer', text: f.answer } })),
  };
}
