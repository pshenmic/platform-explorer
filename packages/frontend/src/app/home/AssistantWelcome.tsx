import { ArrowUpRight, Box, ChartColumn, Globe, Sparkles } from 'lucide-react'
import { dpnsOperationsPrompt, epochRewardsPrompt } from './assistantApi'

const examples = [
  { icon: Box, question: 'What’s in the latest block?' },
  { icon: ChartColumn, question: epochRewardsPrompt },
  { icon: Globe, question: dpnsOperationsPrompt }
]

export function AssistantWelcome({ onAsk }: { onAsk: (question: string) => void }) {
  return (
    <div className="Assistant__Welcome">
      <div className="Assistant__Wave" aria-hidden>
        <svg viewBox="0 -8 400 96" preserveAspectRatio="none">
          {Array.from({ length: 16 }, (_, index) => (
            <path
              key={index}
              style={{ animationDelay: `${-index * 0.14}s` }}
              d={`M-8 ${12 + index * 3} C 82 ${8 + index * 3}, 114 ${94 - index * 4}, 200 40 S 318 ${index * 4 - 14}, 408 ${68 - index * 3}`}
            />
          ))}
        </svg>
        <Sparkles size={46} strokeWidth={1.4} />
      </div>
      <h2>Ask AI about Dash</h2>
      <p>Explore Dash Platform in plain English.</p>
      <div className="Assistant__Examples">
        {examples.map(({ icon: Icon, question }) => (
          <button key={question} type="button" onClick={() => onAsk(question)}>
            <Icon size={18} aria-hidden />
            <span>{question}</span>
            <ArrowUpRight size={17} aria-hidden />
          </button>
        ))}
      </div>
    </div>
  )
}
