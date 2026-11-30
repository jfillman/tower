import { lowerClusterFallback } from './useReleaseContext';

describe('lowerClusterFallback', () => {
  it('takes the cluster of a live lower environment', () => {
    expect(lowerClusterFallback([{ env: 'dev', cluster: 'eks-dev' }, { env: 'prod', cluster: 'eks-prod' }], ['prod'])).toBe('eks-dev');
  });

  it('never takes an upper environment cluster (prod on a third cluster)', () => {
    expect(lowerClusterFallback([{ env: 'prod', cluster: 'eks-prod' }], ['prod'])).toBe('');
    expect(lowerClusterFallback([{ env: 'Prod', cluster: 'eks-prod' }, { env: 'qa', cluster: 'eks-qa' }], ['prod'])).toBe('eks-qa');
  });

  it('is empty with nothing live', () => {
    expect(lowerClusterFallback([], ['prod'])).toBe('');
  });
});
