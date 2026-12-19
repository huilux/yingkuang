import { useEffect, useMemo, useState } from "react";
import { planBatch, planBatchAsync, type BatchOperation, type BatchPlan, type BatchTargets } from "./batch-plan";

type Trial = {
  operation: BatchOperation;
  targets: BatchTargets;
  done: number;
  plan?: BatchPlan;
  samples?: BatchPlan["samples"];
  error?: string;
};

export function useBatchPlan(targets: BatchTargets, operation: BatchOperation) {
  const incomingTargets = targets;
  // The target list is a snapshot for this dialog. Background recovery may add
  // unrelated photos while it is open and must not restart the user's trial.
  const [frozenTargets, setFrozenTargets] = useState(targets);
  const nextById = new Map(incomingTargets.photos.map(photo => [photo.id, photo]));
  const staleTargets = frozenTargets.photos.some(photo => {
    const next = nextById.get(photo.id);
    return !next ||
      incomingTargets.documents[photo.id] !== frozenTargets.documents[photo.id] ||
      incomingTargets.rawDocuments?.[photo.id] !== frozenTargets.rawDocuments?.[photo.id] ||
      incomingTargets.templates[photo.id] !== frozenTargets.templates[photo.id];
  });
  useEffect(() => {
    if (staleTargets) setFrozenTargets(incomingTargets);
  }, [incomingTargets, frozenTargets, staleTargets]);
  targets = frozenTargets;
  const large = targets.photos.length >= 64;
  const immediate = useMemo(() => large ? undefined : planBatch(targets, operation), [large, targets, operation]);
  const source = operation.kind === "custom" ? operation.source : undefined;
  const input = operation.kind === "template" ? operation.template : operation.document;
  const key = operation.kind === "custom" ? JSON.stringify(operation.options)
    : operation.kind === "canvas" ? operation.templateId : operation.kind;
  // Scope completed choices to this dialog's exact document, source and
  // target snapshots. A late result must never enable a different operation.
  const choices = useMemo(() => new Map<string, BatchPlan>(), [targets, source, input, operation.kind]);
  const [trial, setTrial] = useState<Trial>();
  const current = trial?.operation === operation && trial.targets === targets ? trial : undefined;
  const plan = staleTargets ? undefined : immediate ?? current?.plan ?? choices.get(key);
  useEffect(() => {
    if (!large || plan) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => {
      void planBatchAsync(targets, operation, {
        signal,
        onProgress: (done, samples) => {
          if (!signal.aborted) setTrial({ targets, operation, done, samples });
        },
      }).then(result => {
        if (signal.aborted || !result) return;
        if (choices.size >= 3) choices.delete(choices.keys().next().value!);
        choices.set(key, result);
        setTrial({targets, operation, done: result.total, plan: result});
      }).catch(cause => {
        if (!signal.aborted) setTrial({targets, operation, done: 0, error: String(cause)});
      });
    }, 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [large, plan, targets, operation, choices, key]);
  return {
    plan, samples: plan?.samples ?? current?.samples ?? [], done: current?.done ?? 0,
    error: current?.error, total: incomingTargets.photos.length, onSave: incomingTargets.onSave,
  };
}
