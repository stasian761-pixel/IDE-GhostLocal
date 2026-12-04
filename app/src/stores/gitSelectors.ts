import type { BranchItem } from '../core/ipc/types';

/** Returns local branch names from BranchItem[] with fallback to string[] branches. */
export function getLocalBranchNames(branchesList: BranchItem[], branches: string[]): string[] {
  if (branchesList.length > 0) {
    return branchesList.filter((b) => !b.isRemote).map((b) => b.name);
  }
  return branches;
}

/** Returns local branches eligible to be merged into `currentBranch`. */
export function getMergeCandidateBranches(
  branchesList: BranchItem[],
  branches: string[],
  currentBranch: string,
): string[] {
  return getLocalBranchNames(branchesList, branches).filter((b) => b !== currentBranch);
}
