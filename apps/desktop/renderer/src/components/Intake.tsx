import {
  type CreateMissionInput,
  type FuseIpcApi,
  type IntakeAnswer,
  type IntakeQuestion,
  type IntakeQuestions,
  MISSION_MESSAGE_MAX_LENGTH,
  type Workspace,
} from '@fuse/shared';
import { ArrowRight, Check, Folder } from 'lucide-react';
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { formatIpcError, missionTitle } from '../lib/format.ts';
import type { Runner } from '../lib/runners.ts';
import { ErrorNote } from './ErrorNote.tsx';
import { FocusFrame } from './FocusFrame.tsx';
import { FuseLogo } from './FuseLogo.tsx';
import { AgentSelect, PillSelect } from './PillSelect.tsx';

const COLUMN = 'mx-auto w-full max-w-[640px]';
const ADD_FOLDER = '+';

/** An answer in progress: the values of the chosen options, and the user's own words as typed. */
interface Draft {
  selected: string[];
  custom: string;
}

const NO_ANSWER: Draft = { selected: [], custom: '' };

const isAnswered = ({ selected, custom }: Draft) => selected.length > 0 || custom.trim() !== '';

function readAnswers(questions: IntakeQuestion[], drafts: Record<string, Draft>): IntakeAnswer[] {
  return questions.flatMap(({ id, title, options }) => {
    const draft = drafts[id] ?? NO_ANSWER;
    if (!isAnswered(draft)) return [];
    return {
      questionId: id,
      question: title,
      selected: options.filter(({ value }) => draft.selected.includes(value)).map(({ label }) => label),
      custom: draft.custom.trim() || null,
    };
  });
}

function Elapsed() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((prev) => prev + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return <span className="font-mono">{seconds} s</span>;
}

function Question({
  question,
  draft,
  onChange,
}: {
  question: IntakeQuestion;
  draft: Draft;
  onChange: (draft: Draft) => void;
}) {
  const { id, title, subtitle, selectionType, options } = question;
  const single = selectionType === 'single';

  function toggle(value: string) {
    if (single) onChange({ selected: [value], custom: '' });
    else if (draft.selected.includes(value)) {
      onChange({ ...draft, selected: draft.selected.filter((other) => other !== value) });
    } else onChange({ ...draft, selected: [...draft.selected, value] });
  }

  return (
    <fieldset>
      <legend className="text-title font-bold break-words">{title}</legend>
      <p className="mt-1 text-dim">{subtitle ?? (single ? 'Pick one' : 'Pick any that apply')}</p>
      <div className="mt-5 space-y-2">
        {options.map(({ value, label }) => {
          const checked = draft.selected.includes(value);
          return (
            <label key={value} className="option">
              <input
                type={single ? 'radio' : 'checkbox'}
                name={id}
                checked={checked}
                onChange={() => toggle(value)}
                className="sr-only"
              />
              <span aria-hidden="true" className={`option-mark ${single ? 'rounded-full' : 'rounded'}`}>
                {checked && <Check size={12} strokeWidth={2.5} />}
              </span>
              <span className="min-w-0 break-words">{label}</span>
            </label>
          );
        })}
        <input
          aria-label="Your own answer"
          value={draft.custom}
          maxLength={1000}
          onChange={({ target: { value } }) =>
            // One answer means one: typing replaces the option that was picked.
            onChange({ custom: value, selected: single && value.trim() ? [] : draft.selected })
          }
          placeholder="Or type your own answer"
          className="field h-11 px-4"
        />
      </div>
    </fieldset>
  );
}

interface IntakeProps {
  api: FuseIpcApi;
  /** Shared with the command dock, so the text survives leaving this screen. */
  idea: string;
  onChangeIdea: (idea: string) => void;
  workspaces: Workspace[];
  /** The folder to start with, or null when there is none yet. */
  initialWorkspacePath: string | null;
  /** Rejects with a readable Error, and resolves to null when the user cancels. */
  onAddWorkspace: () => Promise<Workspace | null>;
  runners: Runner[];
  /** The agent that writes the questions, or null when none is ready. */
  runner: Runner | null;
  findingAgents: boolean;
  onChooseRunner: (runnerId: string) => void;
  onLeave: () => void;
  /** Creates the mission and opens it. */
  onLaunch: (input: CreateMissionInput) => Promise<void>;
}

type FrameProps = Pick<Parameters<typeof FocusFrame>[0], 'onControlWindow'>;

/** From an idea to a mission: the idea, the agent's questions about it, and the launch. */
export function Intake({
  api,
  idea,
  onChangeIdea,
  workspaces,
  initialWorkspacePath,
  onAddWorkspace,
  runners,
  runner,
  findingAgents,
  onChooseRunner,
  onLeave,
  onLaunch,
  onControlWindow,
}: IntakeProps & FrameProps) {
  const [step, setStep] = useState<'idea' | 'asking' | 'questions'>('idea');
  const [chosenPath, setChosenPath] = useState(initialWorkspacePath);
  const [asked, setAsked] = useState<{ idea: string; path: string; result: IntakeQuestions } | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [index, setIndex] = useState(0);
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Goes up with every question request, so a late answer to an old one is ignored. */
  const request = useRef(0);
  const cardRef = useRef<HTMLDivElement | null>(null);

  const workspace = workspaces.find(({ path }) => path === chosenPath) ?? workspaces[0] ?? null;
  const text = idea.trim();
  const canContinue = text !== '' && text.length <= MISSION_MESSAGE_MAX_LENGTH && !findingAgents;
  const agentName = runner?.name ?? 'The agent';

  // Leaving the screen stops the agent.
  useEffect(
    () => () => {
      request.current += 1;
      void api.cancelIntakeQuestions();
    },
    [api],
  );

  // A new question starts at its top for the keyboard and for a screen reader.
  useEffect(() => {
    if (step === 'questions') cardRef.current?.focus();
  }, [step, index]);

  async function addFolder(): Promise<string | null> {
    setError(null);
    try {
      const added = await onAddWorkspace();
      if (added) setChosenPath(added.path);
      return added?.path ?? null;
    } catch (reason: unknown) {
      setError(formatIpcError(reason));
      return null;
    }
  }

  async function ask(path: string) {
    const id = ++request.current;
    setError(null);
    setStep('asking');
    try {
      // With no agent ready, Claude's own reason says what is missing.
      const result = await api.askIntakeQuestions({ idea: text, workspacePath: path, runnerId: runner?.id ?? 'claude' });
      if (request.current !== id) return;
      setAsked({ idea: text, path, result });
      setDrafts({});
      setIndex(0);
      setStep('questions');
    } catch (reason: unknown) {
      if (request.current !== id) return;
      setError(formatIpcError(reason));
      setStep('idea');
    }
  }

  async function submitIdea() {
    if (!canContinue) return;
    const path = workspace?.path ?? (await addFolder());
    if (path === null) return;
    // The questions are still good when nothing changed since.
    const same = asked?.idea === text && asked.path === path && asked.result.fallbackReason === null;
    if (same) setStep('questions');
    else await ask(path);
  }

  function cancelAsking() {
    request.current += 1;
    setStep('idea');
    void api.cancelIntakeQuestions();
  }

  async function launch() {
    if (!asked || launching) return;
    setLaunching(true);
    setError(null);
    try {
      await onLaunch({
        title: missionTitle(asked.idea),
        workspacePath: asked.path,
        brief: { idea: asked.idea, answers: readAnswers(asked.result.questions, drafts) },
      });
    } catch (reason: unknown) {
      setError(formatIpcError(reason));
      setLaunching(false);
    }
  }

  function renderIdea() {
    return (
      <div className={COLUMN}>
        <div className="flex flex-col items-center text-center">
          <FuseLogo size={72} />
          <h1 className="mt-4 text-display font-bold">What is your idea?</h1>
        </div>
        <form
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            void submitIdea();
          }}
          className="dock mt-8"
        >
          <label htmlFor="idea" className="sr-only">
            Your idea
          </label>
          <textarea
            id="idea"
            autoFocus
            rows={3}
            value={idea}
            onChange={(event) => onChangeIdea(event.target.value)}
            onKeyDown={(event: KeyboardEvent) => {
              if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              void submitIdea();
            }}
            placeholder="Describe what you want to build or change"
            className="block field-sizing-content max-h-72 min-h-28 w-full resize-none px-5 pt-4.5 pb-2 text-base placeholder:text-mute"
          />
          <div className="flex items-center gap-2 p-2.5">
            {runner ? (
              <AgentSelect runners={runners} runner={runner} stage="plan" onChange={onChooseRunner} />
            ) : (
              <span className="pill h-7.5 px-3">{findingAgents ? 'Looking for agents' : 'No agent is ready'}</span>
            )}
            {workspace ? (
              <PillSelect
                label="Folder"
                icon={<Folder size={12} className="mx-0.5" />}
                value={workspace.path}
                onChange={(value) => {
                  if (value === ADD_FOLDER) void addFolder();
                  else setChosenPath(value);
                }}
              >
                {workspaces.map(({ path, name }) => (
                  <option key={path} value={path} title={path}>
                    {name}
                  </option>
                ))}
                <option value={ADD_FOLDER}>Add a folder</option>
              </PillSelect>
            ) : (
              <button type="button" onClick={() => void addFolder()} className="pill h-7.5 gap-1.5 px-3">
                <Folder size={12} />
                Choose a folder
              </button>
            )}
            <button
              type="submit"
              disabled={!canContinue}
              title="Enter to continue, Shift+Enter for a new line"
              className="btn btn-primary ml-auto"
            >
              Continue
              <ArrowRight />
            </button>
          </div>
        </form>
        {text.length > MISSION_MESSAGE_MAX_LENGTH && (
          <ErrorNote
            message={`An idea can have ${MISSION_MESSAGE_MAX_LENGTH.toLocaleString('en-US')} characters. This one has ${text.length.toLocaleString('en-US')}.`}
            className="mt-4"
          />
        )}
        {error && <ErrorNote message={error} className="mt-4" />}
      </div>
    );
  }

  function renderAsking() {
    return (
      <div className={`${COLUMN} flex flex-col items-center text-center`}>
        <FuseLogo size={72} />
        <h1 role="status" className="mt-4 text-title font-bold">
          {agentName} is writing your questions
        </h1>
        <p className="mt-3 line-clamp-3 max-w-full break-words text-dim">{text}</p>
        <p className="mt-6 text-xs text-dim">
          <Elapsed />
        </p>
        <button type="button" autoFocus onClick={cancelAsking} className="btn mt-4">
          Cancel
        </button>
      </div>
    );
  }

  function renderQuestions({ result: { questions, fallbackReason }, path }: NonNullable<typeof asked>) {
    const question = questions[index];
    if (!question) return null;
    const draft = drafts[question.id] ?? NO_ANSWER;
    const isLast = index === questions.length - 1;
    const answer = (next: Draft) => setDrafts((prev) => ({ ...prev, [question.id]: next }));
    return (
      <div className={COLUMN}>
        {fallbackReason !== null && (
          <div role="status" className="mb-4 flex items-start gap-4 px-1 text-dim">
            <p className="min-w-0 flex-1 break-words">
              {agentName} could not write questions for this idea, so these are the standard ones. {fallbackReason}
            </p>
            <button type="button" onClick={() => void ask(path)} className="btn">
              Try again
            </button>
          </div>
        )}
        <form
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            if (isLast) void launch();
            else if (isAnswered(draft)) setIndex(index + 1);
          }}
          className="card p-6 shadow-specular"
        >
          <div ref={cardRef} tabIndex={-1} className="outline-none">
            <p className="text-xs text-dim">
              Question {index + 1} of {questions.length}
            </p>
            <div aria-hidden="true" className="mt-2 mb-6 flex gap-1.5">
              {questions.map(({ id }, position) => (
                <span
                  key={id}
                  className={`h-0.5 flex-1 rounded-full transition-colors ${position <= index ? 'bg-ink' : 'bg-line-strong'}`}
                />
              ))}
            </div>
            <Question key={question.id} question={question} draft={draft} onChange={answer} />
          </div>
          {error && <ErrorNote message={error} className="mt-4" />}
          <div className="mt-6 flex items-center gap-2">
            <button
              type="button"
              disabled={launching}
              onClick={() => (index === 0 ? setStep('idea') : setIndex(index - 1))}
              className="btn mr-auto"
            >
              Back
            </button>
            {!isLast && (
              <button
                type="button"
                onClick={() => {
                  answer(NO_ANSWER);
                  setIndex(index + 1);
                }}
                className="btn"
              >
                Skip
              </button>
            )}
            {isLast ? (
              <button type="submit" disabled={launching} className="btn btn-primary">
                {launching ? 'Launching' : 'Launch mission'}
              </button>
            ) : (
              <button type="submit" disabled={!isAnswered(draft)} className="btn btn-primary">
                Next
              </button>
            )}
          </div>
        </form>
      </div>
    );
  }

  return (
    <FocusFrame label="New mission" onLeave={step === 'idea' ? onLeave : null} onControlWindow={onControlWindow}>
      {step === 'idea' && renderIdea()}
      {step === 'asking' && renderAsking()}
      {step === 'questions' && asked && renderQuestions(asked)}
    </FocusFrame>
  );
}
