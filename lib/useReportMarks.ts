import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { getReportMarks } from './api';
import type { EventRole, ReportMarks } from './reports';

// ⭐ WHO SEES WHICH "REPORTED" MARK (2026-11-30, the user's yes): one way on
// the Event screen, Guest Uploads and Find My Photos. Read by themselves (a
// small call) when the screen opens, when you come back to it, and after a
// report or delete.
// ⛔ Not from the photo list: when the server cannot read the marks, that list
// looks exactly like "no reports" and would wipe correct marks.
//
// - Cannot be read → the last good marks stay. None yet → role null, and then
//   no screen shows a Report button.
// - The server refuses the person (blocked, no access) → cleared.
// - `knownRole`: the role the screen already has from the server. Different
//   from the marks' role → the marks are for another role: not used.
// - An older answer never replaces a newer one, or a report just sent.

const NONE: ReportMarks = {};

export function useReportMarks(slug: string, knownRole?: string) {
  const [state, setState] = useState<{ role: EventRole | null; marks: ReportMarks }>({ role: null, marks: NONE });
  const started = useRef(0);
  const applied = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++started.current;
    const answer = await getReportMarks(slug);
    if (mine <= applied.current || answer.kind === 'failed') return;
    applied.current = mine;
    setState(answer.kind === 'ok' ? { role: answer.role, marks: answer.marks } : { role: null, marks: NONE });
  }, [slug]);

  useFocusEffect(useCallback(() => { void reload(); }, [reload]));

  /** A report was just sent: show it at once, then read the marks again. */
  const noteReported = useCallback((photoId: string) => {
    applied.current = started.current; // answers already on their way are too old
    setState(prev => {
      const old = prev.marks[photoId] ?? { mark: false, count: null, reported: false, waiting: false, no_delete: false, no_report: false };
      const admin = prev.role === 'coadmin';
      return {
        ...prev,
        marks: {
          ...prev.marks,
          [photoId]: { ...old, mark: true, reported: true, waiting: admin || old.waiting, no_delete: admin || old.no_delete },
        },
      };
    });
    void reload();
  }, [reload]);

  const otherRole = !!knownRole && state.role !== null && knownRole !== state.role;
  return {
    role: otherRole ? null : state.role,
    marks: otherRole ? NONE : state.marks,
    reload,
    noteReported,
  };
}
