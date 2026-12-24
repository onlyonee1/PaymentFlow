'use strict';

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const MANIFESTS_DIR = path.resolve(__dirname, '..');

const MANIFEST_FILES = [
  'backend-deployment.yaml',
  'frontend-deployment.yaml',
  'redis.yaml',
  'mongodb-statefulset.yaml',
];

const REQUIRED_ANNOTATIONS = [
  'paymentflow.io/resource-sizing-source',
  'paymentflow.io/resource-sizing-rationale',
  'paymentflow.io/resource-sizing-reviewed',
];

const RESOURCE_FIELDS = [
  'resources.requests.cpu',
  'resources.requests.memory',
  'resources.limits.cpu',
  'resources.limits.memory',
];

function getNestedValue(obj, dotPath) {
  return dotPath.split('.').reduce((acc, key) => (acc != null ? acc[key] : undefined), obj);
}

describe('K8s manifest resource sizing', () => {
  for (const fileName of MANIFEST_FILES) {
    describe(fileName, () => {
      let docs;

      beforeAll(() => {
        const filePath = path.join(MANIFESTS_DIR, fileName);
        const raw = fs.readFileSync(filePath, 'utf8');
        // A file may contain multiple YAML documents (e.g. redis.yaml includes a Service).
        docs = yaml.loadAll(raw);
      });

      it('has a Deployment or StatefulSet document', () => {
        const workload = docs.find(
          (d) => d && (d.kind === 'Deployment' || d.kind === 'StatefulSet'),
        );
        expect(workload).toBeDefined();
      });

      it(`has all three resource-sizing annotations on the pod template (${fileName})`, () => {
        const workload = docs.find(
          (d) => d && (d.kind === 'Deployment' || d.kind === 'StatefulSet'),
        );
        expect(workload).toBeDefined();

        const podAnnotations =
          workload.spec &&
          workload.spec.template &&
          workload.spec.template.metadata &&
          workload.spec.template.metadata.annotations;

        for (const annotation of REQUIRED_ANNOTATIONS) {
          expect(
            podAnnotations && podAnnotations[annotation],
            `${fileName} is missing resource-sizing rationale annotation: ${annotation}`,
          ).toBeTruthy();
        }
      });

      it(`has resource requests and limits on every container (${fileName})`, () => {
        const workload = docs.find(
          (d) => d && (d.kind === 'Deployment' || d.kind === 'StatefulSet'),
        );
        expect(workload).toBeDefined();

        const containers =
          workload.spec &&
          workload.spec.template &&
          workload.spec.template.spec &&
          workload.spec.template.spec.containers;

        expect(
          Array.isArray(containers) && containers.length > 0,
          `${fileName} has no containers defined`,
        ).toBe(true);

        for (const container of containers) {
          for (const field of RESOURCE_FIELDS) {
            const value = getNestedValue(container, field);
            expect(
              value,
              `${fileName} container "${container.name}" is missing ${field}`,
            ).toBeDefined();
          }
        }
      });
    });
  }
});
