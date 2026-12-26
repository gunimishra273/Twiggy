'use client';
import { useState } from 'react';

export interface Answers {
  diet: string;
  allergens: string[];
  city: string;
  budget: number | null;
}

const DIETS = [['veg', 'Veg'], ['jain', 'Jain'], ['eggetarian', 'Eggetarian'], ['nonveg', 'Non-veg']];
const ALLERGENS = ['dairy', 'gluten', 'soy', 'peanut', 'tree_nut', 'egg', 'shellfish'];
const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'];
const BUDGETS = [300, 500, 1000, null];
const nice = (a: string) => a.replace('_', ' ');
const money = (b: number | null) => (b === null ? 'No limit' : `₹${b}`);

/** One question at a time. Answered ones stay as cards that can be reopened. */
export function Questions({ initial, action, onDone, below }: { initial?: Answers; action: string; onDone: (a: Answers) => void; below?: React.ReactNode }) {
  const [step, setStep] = useState(initial ? 4 : 0);
  const [a, setA] = useState<Answers>(initial ?? { diet: '', allergens: [], city: '', budget: 500 });
  const next = (patch: Partial<Answers>) => {
    setA({ ...a, ...patch });
    setStep(step + 1);
  };
  const done = [
    ['How you eat', DIETS.find(([v]) => v === a.diet)?.[1]],
    ['You avoid', a.allergens.map(nice).join(', ') || 'Nothing'],
    ['Delivering in', a.city],
    ['Budget per order', money(a.budget)],
  ].slice(0, step);
  const choice = (on: boolean) => `b ${on ? 'on' : 'g'}`;

  return (
    <div className="steps">
      <div className="stack">
        {done.map(([q, v], i) => (
          <button key={q} className="card in" onClick={() => setStep(i)}>
            <span className="muted">{q}</span> <span className="chip">Change</span>
            <br />
            <span className="d" style={{ fontSize: 28 }}>{v}</span>
          </button>
        ))}
        {below}
      </div>
      <div key={step} className="in">
        {step > 0 && <button className="back" onClick={() => setStep(step - 1)}>← Back</button>}
        <h1 style={{ margin: '24px 0' }}>
          {['How do you eat?', 'Anything you can’t have?', 'Where are you?', 'Spend up to?', 'You’re set.'][step]}
        </h1>
        <div className="row">
          {step === 0 && DIETS.map(([v, l]) => <button key={v} className={choice(a.diet === v)} onClick={() => next({ diet: v })}>{l}</button>)}
          {step === 1 && (
            <>
              {ALLERGENS.map((x) => (
                <button key={x} aria-pressed={a.allergens.includes(x)} className={choice(a.allergens.includes(x))}
                  onClick={() => setA({ ...a, allergens: a.allergens.includes(x) ? a.allergens.filter((y) => y !== x) : [...a.allergens, x] })}>
                  {nice(x)}
                </button>
              ))}
              <button className="b" onClick={() => next({})}>Next</button>
            </>
          )}
          {step === 2 && CITIES.map((c) => <button key={c} className={choice(a.city === c)} onClick={() => next({ city: c })}>{c}</button>)}
          {step === 3 && BUDGETS.map((b) => <button key={String(b)} className={choice(a.budget === b)} onClick={() => next({ budget: b })}>{money(b)}</button>)}
          {step === 4 && <button className="b" onClick={() => onDone(a)}>{action}</button>}
        </div>
      </div>
    </div>
  );
}
