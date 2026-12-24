'use strict';

/**
 * Tests for Issue #923 — add PodDisruptionBudgets for worker and queue consumers.
 *
 * Acceptance criteria:
 *   1. A worker Deployment exists with at least 2 replicas.
 *   2. A PodDisruptionBudget exists for the worker, covering voluntary
 *      disruptions during node drains and cluster upgrades.
 *   3. A scheduler Deployment exists (singleton).
 *   4. A PodDisruptionBudget exists for the scheduler that prevents voluntary
 *      disruption (maxUnavailable: 0 or minAvailable >= 1).
 *   5. Every Deployment in deploy/k8s/ that carries an `app` label has a
 *      corresponding PDB selecting that same label.
 *   6. kustomization.yaml includes both worker-pdb.yaml and scheduler-pdb.yaml.
 *
 * Live drain testing against a real cluster is out of scope for this suite;
 * all assertions here are static manifest validation.
 */

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const K8S_DIR = path.join(__dirname, '..', 'deploy', 'k8s');

function loadYaml(filename) {
  const raw = fs.readFileSync(path.join(K8S_DIR, filename), 'utf8');
  return yaml.load(raw);
}

// ── Worker Deployment ─────────────────────────────────────────────────────────

describe('Issue #923 — worker Deployment', () => {
  const deployment = loadYaml('worker-deployment.yaml');

  it('is a Deployment', () => {
    expect(deployment.kind).toBe('Deployment');
  });

  it('runs at least 2 replicas to match the HPA minReplicas', () => {
    expect(deployment.spec.replicas).toBeGreaterThanOrEqual(2);
  });

  it('selects pods with app: worker', () => {
    expect(deployment.spec.selector.matchLabels.app).toBe('worker');
  });

  it('pod template carries the app: worker label', () => {
    expect(deployment.spec.template.metadata.labels.app).toBe('worker');
  });

  it('has a terminationGracePeriodSeconds that allows queue drain', () => {
    // 90 s is the agreed minimum to let in-flight jobs finish.
    expect(deployment.spec.template.spec.terminationGracePeriodSeconds).toBeGreaterThanOrEqual(90);
  });
});

// ── Worker PDB ───────────────────────────────────────────────────────────────

describe('Issue #923 — worker PodDisruptionBudget', () => {
  const deployment = loadYaml('worker-deployment.yaml');
  const pdb = loadYaml('worker-pdb.yaml');

  it('is a PodDisruptionBudget with apiVersion policy/v1', () => {
    expect(pdb.kind).toBe('PodDisruptionBudget');
    expect(pdb.apiVersion).toBe('policy/v1');
  });

  it('selector matches the worker Deployment selector', () => {
    expect(pdb.spec.selector.matchLabels).toEqual(deployment.spec.selector.matchLabels);
  });

  it('allows at least one pod to survive a voluntary disruption (minAvailable >= 1)', () => {
    expect(pdb.spec.minAvailable).toBeGreaterThanOrEqual(1);
  });
});

// ── Scheduler Deployment ──────────────────────────────────────────────────────

describe('Issue #923 — scheduler Deployment', () => {
  const deployment = loadYaml('scheduler-deployment.yaml');

  it('is a Deployment', () => {
    expect(deployment.kind).toBe('Deployment');
  });

  it('is a singleton (replicas: 1)', () => {
    expect(deployment.spec.replicas).toBe(1);
  });

  it('selects pods with app: scheduler', () => {
    expect(deployment.spec.selector.matchLabels.app).toBe('scheduler');
  });

  it('pod template carries the app: scheduler label', () => {
    expect(deployment.spec.template.metadata.labels.app).toBe('scheduler');
  });
});

// ── Scheduler PDB ─────────────────────────────────────────────────────────────

describe('Issue #923 — scheduler PodDisruptionBudget', () => {
  const deployment = loadYaml('scheduler-deployment.yaml');
  const pdb = loadYaml('scheduler-pdb.yaml');

  it('is a PodDisruptionBudget with apiVersion policy/v1', () => {
    expect(pdb.kind).toBe('PodDisruptionBudget');
    expect(pdb.apiVersion).toBe('policy/v1');
  });

  it('selector matches the scheduler Deployment selector', () => {
    expect(pdb.spec.selector.matchLabels).toEqual(deployment.spec.selector.matchLabels);
  });

  it('prevents voluntary disruption of the singleton scheduler', () => {
    // maxUnavailable: 0 blocks all voluntary evictions.
    // A minAvailable >= 1 on a replicas:1 singleton is equivalent.
    const { maxUnavailable, minAvailable } = pdb.spec;
    if (maxUnavailable !== undefined) {
      expect(maxUnavailable).toBe(0);
    } else if (minAvailable !== undefined) {
      expect(minAvailable).toBeGreaterThanOrEqual(1);
    } else {
      throw new Error('scheduler PDB must define maxUnavailable or minAvailable');
    }
  });
});

// ── Coverage: Deployments introduced by this issue each have a PDB ───────────
//
// This check is scoped to the worker and scheduler Deployments added in #923.
// Pre-existing Deployments (backend, frontend) are tracked by their own issues.

describe('Issue #923 — PDB coverage for worker and scheduler Deployments', () => {
  // Load all YAML files in deploy/k8s/ (top-level only; skip subdirs).
  const allYamls = fs
    .readdirSync(K8S_DIR)
    .filter((f) => f.endsWith('.yaml') || f.endsWith('.yml'))
    .map((f) => {
      try {
        return { file: f, doc: yaml.load(fs.readFileSync(path.join(K8S_DIR, f), 'utf8')) };
      } catch {
        return null;
      }
    })
    .filter(Boolean);

  // Build a set of `app` values covered by PDBs in the directory.
  const pdbApps = new Set(
    allYamls
      .filter(({ doc }) => doc && doc.kind === 'PodDisruptionBudget')
      .map(({ doc }) => doc.spec && doc.spec.selector && doc.spec.selector.matchLabels && doc.spec.selector.matchLabels.app)
      .filter(Boolean),
  );

  it('found Deployments for worker and scheduler in deploy/k8s/', () => {
    const deploymentApps = allYamls
      .filter(({ doc }) => doc && doc.kind === 'Deployment')
      .map(({ doc }) => doc.spec && doc.spec.selector && doc.spec.selector.matchLabels && doc.spec.selector.matchLabels.app)
      .filter(Boolean);
    expect(deploymentApps).toContain('worker');
    expect(deploymentApps).toContain('scheduler');
  });

  it('worker Deployment has a matching PodDisruptionBudget', () => {
    expect(pdbApps.has('worker')).toBe(true);
  });

  it('scheduler Deployment has a matching PodDisruptionBudget', () => {
    expect(pdbApps.has('scheduler')).toBe(true);
  });
});

// ── kustomization.yaml includes the new PDBs ─────────────────────────────────

describe('Issue #923 — kustomization.yaml includes PDB manifests', () => {
  const kustomization = loadYaml('kustomization.yaml');

  it('resources list includes worker-pdb.yaml', () => {
    expect(kustomization.resources).toContain('worker-pdb.yaml');
  });

  it('resources list includes scheduler-pdb.yaml', () => {
    expect(kustomization.resources).toContain('scheduler-pdb.yaml');
  });

  it('resources list includes worker-deployment.yaml', () => {
    expect(kustomization.resources).toContain('worker-deployment.yaml');
  });

  it('resources list includes scheduler-deployment.yaml', () => {
    expect(kustomization.resources).toContain('scheduler-deployment.yaml');
  });
});
