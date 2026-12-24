import { type MissionSession, STAGE_LABELS } from '@fuse/shared';
import { useState } from 'react';
import type { Runner } from '../../lib/runners.ts';
import type { MissionActions, MissionActivity, MissionView } from '../../lib/useMission.ts';
import { COLUMN } from '../CenterCanvas.tsx';
import { ErrorNote } from '../ErrorNote.tsx';

interface GateAction {
  label: string;
  run: () => void;
  disabled?: boolean;
}

interface Gate {
  text: string;
  /** From left to right. The last one is the next step of the lifecycle. */
  actions: GateAction[];
}

const ACTIVITY_LABELS: Partial<Record<MissionActivity, string>> = {
  starting: 'Starting the agent',
  checking: 'Running the checks. This can take a few minutes',
  merging: 'Committing and merging',
  discarding: 'Deleting the worktree',
};

const countFiles = (count: number) => `${count} ${count === 1 ? 'file' : 'files'}`;

interface StageGateProps {
  mission: MissionSession;
  view: MissionView;
  activity: MissionActivity | null;
  error: string | null;
  /** Agents work in the workspace folder itself, because it is not a git repository. */
  worksInFolder: boolean;
  /** The agent for a plan or spec, or null when none is ready. */
  planner: Runner | null;
  /** The agent that can edit files, or null when it is not ready. */
  builder: Runner | null;
  actions: MissionActions;
}

/** The step between this stage and the next one: what is done, what is missing, and the button for it. */
export function StageGate(props: StageGateProps) {
  const { mission, view, activity, error, worksInFolder, planner, builder, actions } = props;
  const { execution, files, filesError } = view;
  const { runs, plan, built, worktree, verifyResults, verified } = execution;
  const [message, setMessage] = useState(mission.title);
  const [confirming, setConfirming] = useState(false);

  const running = runs.some((run) => run.status === 'running');
  const merging = mission.stage === 'ship' && verified && worktree !== null && files.length > 0;

  function describe(): Gate | null {
    if (mission.status === 'completed' || running) return null;

    const discard: GateAction[] = worktree ? [{ label: 'Discard', run: () => setConfirming(true) }] : [];
    const check = (label: string): GateAction => ({ label, run: () => void actions.check() });
    const build = (label: string, prompt: string, move = false): GateAction => ({
      label,
      disabled: builder === null,
      run: () => {
        if (builder) void actions.run(builder.id, prompt, move ? 'build' : undefined);
      },
    });
    const ask = (label: string, prompt: string, stage?: 'spec'): GateAction[] =>
      planner ? [{ label, run: () => void actions.run(planner.id, prompt, stage) }] : [];
    const noBuilder = 'Install Claude Code to build. Local Brain can only plan';

    switch (mission.stage) {
      case 'plan':
      case 'spec': {
        const isSpec = mission.stage === 'spec';
        const hasSpec = runs.some((run) => run.stage === 'spec' && run.status === 'succeeded');
        if (plan === null) {
          return {
            text: planner ? `No ${mission.stage} yet` : 'No agent is ready. Install Claude Code or start Ollama',
            actions: isSpec
              ? ask('Write the spec', 'Write the spec for this mission')
              : ask(planner ? `${STAGE_LABELS.plan} with ${planner.name}` : STAGE_LABELS.plan, 'Plan this mission'),
          };
        }
        return {
          text:
            builder === null
              ? noBuilder
              : worksInFolder
                ? 'Not a git repository, so the agent edits this folder directly'
                : `${isSpec && hasSpec ? STAGE_LABELS.spec : STAGE_LABELS.plan} ready. No file changes until you approve it`,
          actions: [
            ...(hasSpec ? [] : ask('Write a spec', 'Write the spec for this plan', 'spec')),
            build(`Approve & ${STAGE_LABELS.build}`, 'Build the approved plan', true),
          ],
        };
      }
      case 'build':
        if (!built) {
          const tried = runs.at(-1)?.stage === 'build';
          return {
            text: builder === null ? noBuilder : tried ? 'The build did not finish' : 'Ready to build the approved plan',
            actions: [...discard, build(tried ? 'Build again' : 'Start build', 'Build the approved plan')],
          };
        }
        return {
          text: !worktree
            ? 'Build finished'
            : `Build finished with ${files.length === 0 ? 'no changes' : `changes in ${countFiles(files.length)}`}`,
          actions: [...discard, check('Run checks')],
        };
      case 'verify': {
        if (verifyResults === null) return { text: 'The checks have not run yet', actions: [check('Run checks')] };
        const failed = verifyResults.filter(({ passed }) => !passed).length;
        if (failed > 0) {
          return {
            text: `${failed} of ${verifyResults.length} checks failed`,
            actions: [check('Run again'), build(`Fix in ${STAGE_LABELS.build}`, 'Fix the failed checks', true)],
          };
        }
        if (!verified) return { text: 'Files changed after the checks', actions: [check('Run checks again')] };
        return {
          text: verifyResults.length === 0 ? 'This project has no checks to run' : 'All checks passed',
          actions: [{ label: `Continue to ${STAGE_LABELS.ship}`, run: () => void actions.move('ship') }],
        };
      }
      case 'ship':
        if (!verified) {
          return { text: 'Files changed after the checks', actions: [...discard, check('Run checks again')] };
        }
        if (!worktree) {
          return {
            text: 'The changes are already in this folder',
            actions: [{ label: 'Finish mission', run: () => void actions.merge(mission.title) }],
          };
        }
        if (files.length === 0) {
          return { text: filesError ?? 'This mission changed no files, so there is nothing to merge', actions: discard };
        }
        return {
          text: `${countFiles(files.length)} from ${worktree.branchName}`,
          actions: [
            ...discard,
            {
              label: `Commit and merge into ${worktree.baseBranch}`,
              disabled: !message.trim(),
              run: () => void actions.merge(message),
            },
          ],
        };
    }
  }

  const activityLabel = activity && ACTIVITY_LABELS[activity];
  const gate: Gate | null = activityLabel
    ? { text: activityLabel, actions: [] }
    : confirming && worktree
      ? {
          text: `Delete this mission's branch and ${files.length === 0 ? 'worktree' : `changes in ${countFiles(files.length)}`}? You cannot undo this`,
          actions: [
            { label: 'Cancel', run: () => setConfirming(false) },
            {
              label: 'Delete changes',
              run: () => {
                setConfirming(false);
                void actions.discard();
              },
            },
          ],
        }
      : describe();
  if (!gate && !error) return null;

  // Deleting is never the highlighted choice.
  const primaryIndex = confirming ? -1 : (gate?.actions.length ?? 0) - 1;

  return (
    <div className="shrink-0 px-6 pb-2">
      <section aria-label="Next step" className={`card space-y-2 p-2 pl-4 ${COLUMN}`}>
        {error && <ErrorNote message={error} className="py-1.5 pr-2" />}
        {merging && !confirming && !activityLabel && (
          <label className="flex items-center gap-3 text-dim">
            <span className="shrink-0">Commit message</span>
            <input value={message} onChange={(event) => setMessage(event.target.value)} className="field h-8" />
          </label>
        )}
        {gate && (
          <div className="flex min-h-8 items-center gap-2">
            <p role="status" className="mr-auto min-w-0 text-dim">
              {gate.text}
            </p>
            {gate.actions.map((action, index) => (
              <button
                key={action.label}
                type="button"
                disabled={action.disabled || activity !== null}
                onClick={action.run}
                className={`btn ${index === primaryIndex && action.label !== 'Discard' ? 'btn-primary' : ''}`}
              >
                {action.label}
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
