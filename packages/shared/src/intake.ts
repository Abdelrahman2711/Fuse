import type { AgentRunnerId } from './execution.ts';

export interface IntakeOption {
  value: string;
  label: string;
}

/** A clarifying question about a new mission. */
export interface IntakeQuestion {
  id: string;
  title: string;
  subtitle: string | null;
  selectionType: 'single' | 'multiple';
  options: IntakeOption[];
  /** The user can always answer in their own words. */
  allowCustomInput: true;
}

export interface AskIntakeQuestionsInput {
  /** 1 to `MISSION_MESSAGE_MAX_LENGTH` characters after trimming. */
  idea: string;
  /** Must be the path of a known `Workspace`. The agent may read it. */
  workspacePath: string;
  runnerId: AgentRunnerId;
}

export interface IntakeQuestions {
  questions: IntakeQuestion[];
  /** Why the agent could not write the questions, so these are the standard ones. Null when it wrote them. */
  fallbackReason: string | null;
}

export interface IntakeAnswer {
  questionId: string;
  question: string;
  /** Labels of the chosen options. */
  selected: string[];
  /** The user's own words, or null. */
  custom: string | null;
}

/** What the user asked for when the mission was created. Every agent run gets it. */
export interface MissionBrief {
  idea: string;
  /** Skipped questions are left out. */
  answers: IntakeAnswer[];
}
