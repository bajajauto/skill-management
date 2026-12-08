export type NodeType = 'skill' | 'subskill' | 'task'
export type StructureKey = 'skill-subskill-task' | 'skill-subskill' | 'skill-task'
export type Difficulty = 'easy' | 'medium' | 'hard'

export interface Level {
  id: string
  name: string
}

export type Scale =
  | { type: 'binary'; yesLabel: string; noLabel: string; allowNA: boolean }
  | { type: 'likert'; points: number; labels: string[]; startAtZero: boolean }
  | { type: 'percentage'; step: number }

export interface SkillNode {
  /** Set when the skill applies to one job profile only (imported frameworks). */
  jobProfile?: string
  sourceName?: string
  id: string
  type: NodeType
  parentId: string | null
  name: string
  description: string
  levelId: string | null
  critical: boolean
}

export interface Question {
  id: string
  text: string
  options: [string, string, string, string]
  correct: 'A' | 'B' | 'C' | 'D' | ''
  explanation: string
  difficulty: Difficulty
  topic: string
  skillId: string | null
  levelId: string | null
  active: boolean
  /** Sub-skill the question belongs to, as written in the question bank file. */
  subSkill?: string
  /** Only multiple choice is supported. */
  type?: 'MCQ'
  /** Marks for a correct answer. */
  score?: number
}

/** Percent bands that convert to a 1-4 score (1 and 2 Basic, 3 Intermediate, 4 Advanced). 0 is reserved for "not assessed". */
export interface Bands {
  s1Max: number
  s2Max: number
  s3Max: number
}

export interface ScoringConfig {
  manager: Bands
  test: Bands
  courseTriggerBelow: 1 | 2 | 3 | 4
  progressionMin: 1 | 2 | 3 | 4
  /** A different target for a proficiency level, by level id. Levels not listed use `progressionMin`. */
  levelTargets: Record<string, 1 | 2 | 3 | 4>
  weights: Record<Difficulty, number>
  missingInput: 'incomplete' | 'treat-as-zero'
}

export const ORGANIZATIONS = ['BAL', 'BACL', 'BATL', 'BAF'] as const
export type Organization = (typeof ORGANIZATIONS)[number]

/** When a validation comment is required. Nothing ticked means optional; 'always' implies both ends. */
export interface EvidenceRule {
  always: boolean
  lowest: boolean
  highest: boolean
}

/** Which setup steps the TD admin has signed off, either by accepting the defaults or by editing them. */
export interface Reviewed {
  framework: boolean
  scoring: boolean
}

export type CohortDeadlines = Pick<Config, 'cycleStartDate' | 'cycleEndDate' | 'selfAssessmentDeadline' | 'testDeadline' | 'evaluationDeadline' | 'calibrationDeadline'>

export interface Config {
  reviewed: Reviewed
  organization: Organization | ''
  businessUnit: string
  structure: StructureKey
  ratedAt: NodeType
  labels: Record<NodeType, string>
  levels: Level[]
  scale: Scale
  evidence: EvidenceRule
  /** Names of the scores 1 to 4 on manager and test results. */
  scoreNames: string[]
  /** Names of the choices 1 to 4 on the self assessment. */
  selfNames: string[]
  /** Last day (YYYY-MM-DD) the skip-level manager can calibrate. Employees see their manager's scores after it. */
  calibrationDeadline: string
  /** Last day (YYYY-MM-DD) managers can evaluate their team. */
  evaluationDeadline: string
  /** Last day for the self assessment, and for starting the objective test. Empty means no deadline. */
  selfAssessmentDeadline: string
  testDeadline: string
  /** The assessment cycle. After the end date the cohort counts as completed. */
  cycleStartDate: string
  cycleEndDate: string
  scoring: ScoringConfig
}

export interface Publication {
  version: number
  at: string
}

export interface AppState {
  config: Config
  nodes: SkillNode[]
  questions: Question[]
  publication: Publication | null
  dirtySincePublish: boolean
}

export type AdminSection = 'overview' | 'deadlines' | 'framework' | 'skills' | 'questions' | 'scoring' | 'publish'


export type CohortStatus = 'draft' | 'live' | 'completed'

export interface CohortSummary {
  id: string
  status: CohortStatus
  closedAt: string | null
  organization: string
  businessUnit: string
  version: number | null
  publishedAt: string | null
  dirty: boolean
  skills: number
  tasks: number
  questions: number
  updatedAt: string
  /** YYYY-MM-DD, or empty where no date is set. */
  deadlines: CohortDeadlines
  /** The cycle's end date has passed, so it takes a later one to reopen. */
  ended: boolean
}
