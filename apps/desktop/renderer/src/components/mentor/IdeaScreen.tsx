import { MISSION_MESSAGE_MAX_LENGTH, type WindowAction, type Workspace } from '@fuse/shared';
import { ArrowRight, Folder } from 'lucide-react';
import { type FormEvent, type KeyboardEvent, useRef, useState } from 'react';
import { formatIpcError } from '../../lib/format.ts';
import { ErrorNote } from '../ErrorNote.tsx';
import { FocusFrame } from '../FocusFrame.tsx';
import { FuseLogo } from '../FuseLogo.tsx';
import { PillSelect } from '../PillSelect.tsx';
import { Writing } from '../personas/Writing.tsx';

const ADD_FOLDER = '+';

interface IdeaScreenProps {
  /** Shared with the command dock, so the text survives leaving this screen. */
  idea: string;
  onChangeIdea: (idea: string) => void;
  workspaces: Workspace[];
  /** The folder to start with, or null when there is none yet. */
  initialWorkspacePath: string | null;
  /** Rejects with a readable Error, and resolves to null when the user cancels. */
  onAddWorkspace: () => Promise<Workspace | null>;
  mentorName: string;
  /** Sends the first message, and opens the conversation once the reply is here. Rejects with a readable Error. */
  onStart: (text: string, workspacePath: string) => Promise<void>;
  /** Stops the first reply. `onStart` then rejects. */
  onCancel: () => void;
  onLeave: () => void;
  onControlWindow: (action: WindowAction) => void;
}

/** The start of every conversation: anything the user wants to say, and the folder it is about. */
export function IdeaScreen({
  idea,
  onChangeIdea,
  workspaces,
  initialWorkspacePath,
  onAddWorkspace,
  mentorName,
  onStart,
  onCancel,
  onLeave,
  onControlWindow,
}: IdeaScreenProps) {
  const [chosenPath, setChosenPath] = useState(initialWorkspacePath);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancelled = useRef(false);

  const workspace = workspaces.find(({ path }) => path === chosenPath) ?? workspaces[0] ?? null;
  const text = idea.trim();
  const tooLong = text.length > MISSION_MESSAGE_MAX_LENGTH;
  const canStart = text !== '' && !tooLong && !starting;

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

  async function start() {
    if (!canStart) return;
    const path = workspace?.path ?? (await addFolder());
    if (path === null) return;
    setStarting(true);
    setError(null);
    cancelled.current = false;
    try {
      await onStart(text, path);
    } catch (reason: unknown) {
      if (!cancelled.current) setError(formatIpcError(reason));
      setStarting(false);
    }
  }

  return (
    <FocusFrame label="New mission" onLeave={starting ? null : onLeave} onControlWindow={onControlWindow}>
      <div className="mx-auto w-full max-w-[640px]">
        <div className="flex flex-col items-center text-center">
          <FuseLogo size={72} />
          <h1 className="mt-4 text-display font-bold">What is your idea?</h1>
        </div>
        <form
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            void start();
          }}
          className="dock mt-8"
        >
          <label htmlFor="idea" className="sr-only">
            Message {mentorName}
          </label>
          <textarea
            id="idea"
            autoFocus
            rows={3}
            value={idea}
            readOnly={starting}
            onChange={(event) => onChangeIdea(event.target.value)}
            onKeyDown={(event: KeyboardEvent) => {
              if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              void start();
            }}
            placeholder="Describe what you want to build, or just say hi"
            className="block field-sizing-content max-h-72 min-h-28 w-full resize-none px-5 pt-4.5 pb-2 text-base placeholder:text-mute"
          />
          <div className="flex items-center gap-2 p-2.5">
            {workspace ? (
              <PillSelect
                label="Folder"
                icon={<Folder size={12} className="mx-0.5" />}
                text={workspace.name}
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
              disabled={!canStart}
              title="Enter to continue, Shift+Enter for a new line"
              className="btn btn-primary ml-auto"
            >
              Continue
              <ArrowRight />
            </button>
          </div>
        </form>
        {starting && (
          <div className="mt-4">
            <Writing
              name={mentorName}
              onStop={() => {
                cancelled.current = true;
                onCancel();
              }}
            />
          </div>
        )}
        {tooLong && (
          <ErrorNote
            message={`A message can have ${MISSION_MESSAGE_MAX_LENGTH.toLocaleString('en-US')} characters. This one has ${text.length.toLocaleString('en-US')}.`}
            className="mt-4"
          />
        )}
        {error && <ErrorNote message={error} className="mt-4" />}
      </div>
    </FocusFrame>
  );
}
