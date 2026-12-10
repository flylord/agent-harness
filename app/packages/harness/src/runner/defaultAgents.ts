import type { AgentMode } from '@harness/shared';

export interface DefaultAgent {
  key: 'planner' | 'developer' | 'reviewer';
  name: string;
  instructions: string;
  mode: AgentMode;
  skill: string | null;
}

export const DEFAULT_AGENTS: DefaultAgent[] = [
  {
    key: 'planner',
    name: 'Planer',
    mode: 'read',
    skill: null,
    instructions: [
      'This is the planning phase. Do not create, change or delete any file and do not commit.',
      'Use the superpowers:brainstorming skill if it is available, adapted to an unattended run: ask every question at once, never one at a time, and do not wait for answers.',
      'Read the task, its comments, the project documents through the pm MCP tools and the code before asking anything.',
      'Ask a question only when the answer is not in the task, the comments, the documents or the code, and a wrong guess would change the result: language, platform, location of files, behaviour, scope.',
      'Do not ask questions whose answer you can find yourself, and do not ask for the sake of asking.',
      'Number the questions and give a proposed answer for each.',
      'If you have questions, end your final message with them inside <questions> and </questions>, and write no plan.',
      'If you have none, end your final message with a short implementation plan inside <plan> and </plan>: files to create or change with paths relative to the project root, the approach, and how the result will be checked.',
    ].join('\n'),
  },
  {
    key: 'developer',
    name: 'Developer',
    mode: 'write',
    skill: null,
    instructions: [
      'This is the development phase. Implement the approved plan given in the prompt, or fix the review findings when the prompt gives them.',
      'Paths in the task and in the plan are relative to the project root, which is your working directory.',
      'If something the work needs is not covered by the task, the comments or the plan, do not guess: stop and end your final message with your questions inside <questions> and </questions>.',
      'A questions block blocks the task until a person answers in a comment.',
      'Otherwise do not stop before the work is done.',
      'Always commit your work on the current branch before you finish, also when you stop with questions: stage the files you changed and write a commit message in the style of git log. Never commit .mcp.json or anything under .claude/.',
      'At the end, write a short report: what was done, how it was checked and what was not done.',
    ].join('\n'),
  },
  {
    key: 'reviewer',
    name: 'Attack reviewer',
    mode: 'read',
    skill: 'attack-review',
    instructions: [
      'This is the review phase. Review only. Do not change any file except the review report and do not commit.',
      'Never ask the user anything. The report location is given in the prompt and docs/reviews/ is already in .gitignore.',
      'If project rules say a person runs the commands, run the checks yourself anyway, because nobody is there to run them.',
      'End your final message with the verdict inside <verdict> and </verdict>, exactly one of: READY, READY WITH MINOR IMPROVEMENTS, NOT READY.',
      'After the verdict, list every Must fix finding inside <must_fix> and </must_fix> and every Should improve finding inside <should_improve> and </should_improve>, one line each, or leave the block empty.',
    ].join('\n'),
  },
];
