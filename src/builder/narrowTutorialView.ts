import type { WorkflowNode } from '../../shared/types';

/** Same phone breakpoint the canvas fit uses. */
export const NARROW_CANVAS_MAX_WIDTH = 620;

/** Readable starting zoom for tutorial workflows on phones. */
export const TUTORIAL_PHONE_ZOOM = 0.72;
export const TUTORIAL_PHONE_LEFT = 16;
export const TUTORIAL_PHONE_TOP = 110;

/** True only for tutorials on a narrow screen. Desktop keeps the normal fit. */
export function shouldUseTutorialPhoneView(width: number, tutorialMode: boolean): boolean {
  return tutorialMode && width <= NARROW_CANVAS_MAX_WIDTH;
}

/** Pick the first guide note so the phone start view shows the intro. */
export function tutorialStartNode(nodes: WorkflowNode[]): WorkflowNode | null {
  return (
    nodes
      .filter((node) => node.type === 'core.note')
      .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x)[0] ?? null
  );
}

/** Place the first note below the phone toolbar at a readable zoom. */
export function getTutorialPhoneViewport(position: { x: number; y: number }) {
  const zoom = TUTORIAL_PHONE_ZOOM;
  return {
    x: TUTORIAL_PHONE_LEFT - position.x * zoom,
    y: TUTORIAL_PHONE_TOP - position.y * zoom,
    zoom,
  };
}
