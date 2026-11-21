import glob
import re

files_and_interfaces = [
    ("docs/Features/FEAT-SCR06-011-declarative-rules-manager/detail-declarative-rules-flow.md", ["LearnedRule", "LearnedRulesManifest"]),
    ("docs/Features/FEAT-SCR06-014-rule-conflict-resolver/detail-rule-conflict-resolution-flow.md", ["ConflictResolutionAction", "ConflictDetectionResult"]),
    ("docs/Features/FEAT-SCR06-015-episodic-memory-chronicle/detail-episodic-memory-ledger.md", ["MemoryEvolutionEvent"]),
    ("docs/Features/FEAT-SCR07-011-scoped-settings-cascade-manager/detail-scoped-cascade-persistence.md", ["AppSettings", "ScopedSettingValue", "UpdateSettingPayload"]),
    ("docs/Features/FEAT-SCR07-014-keybindings-conflict-resolver/detail-keybindings-conflict-resolution.md", ["KeybindingEntry", "KeybindingConflictReport"]),
    ("docs/Features/FEAT-SCR07-016-ai-inference-hardware-configurator/detail-inference-hardware-tuner.md", ["AiInferenceSettings", "HardwareVulkanSettings", "VramCalculationResult"]),
    ("docs/Features/FEAT-SCR08-018-nucleo-fuzzy-file-matcher/detail-nucleo-matcher-cache-pipeline.md", ["QuickOpenFileItem"]),
    ("docs/Features/FEAT-SCR08-019-unified-prefix-command-dispatcher/detail-prefix-dispatcher-action-registry.md", ["CommandAction"]),
    ("docs/Features/FEAT-SCR08-020-semantic-rag-rules-search-engine/detail-semantic-rag-search-pipeline.md", ["RagMatchItem", "QuickOpenRagResponse"]),
    ("docs/Features/FEAT-SCR08-022-checkpoint-search-rollback-bridge/detail-checkpoint-search-rollback-flow.md", ["CheckpointSummaryItem", "RollbackExecutionResult"]),
    ("docs/Features/FEAT-SCR09-017-native-git-staging-manager/detail-staging-working-tree-flow.md", ["GitFileDeltaStatus", "GitFileEntry", "GitStatusSummary"]),
    ("docs/Features/FEAT-SCR09-018-ai-commit-generator/detail-ai-commit-generation-pipeline.md", ["GenerateCommitPayload", "CommitMessageResult"]),
    ("docs/Features/FEAT-SCR09-019-commit-graph-branch-navigator/detail-commit-graph-renderer-pipeline.md", ["GraphNode", "CommitFileChange", "CommitDetails"]),
    ("docs/Features/FEAT-SCR09-020-ai-merge-conflict-resolver/detail-merge-conflict-resolution-flow.md", ["ConflictChunk", "AiResolveResult"]),
    ("docs/Features/FEAT-SCR09-021-remote-sync-precommit-shield/detail-air-gapped-sync-secret-scanner.md", ["SecretMatch", "SecretScanResult", "RemoteSyncApprovalPayload"]),
    ("docs/Features/FEAT-SCR09-022-repository-lifecycle-lock-supervisor/detail-repo-lifecycle-recovery-flow.md", ["RepoInitOptions", "LockStatus"]),
]

for filepath, ifaces in files_and_interfaces:
    with open(filepath, "r", encoding="utf-8") as f:
        content = f.read()
    print(f"\n=================== {filepath} ===================")
    for iface in ifaces:
        # Match interface or type definition
        m = re.search(r'((?:export\s+)?(?:interface|type)\s+' + iface + r'[\s\S]*?^})', content, re.MULTILINE)
        if m:
            print(f"\n--- {iface} ---")
            print(m.group(1))
        else:
            m2 = re.search(r'((?:export\s+)?(?:interface|type)\s+' + iface + r'[\s\S]*?;)', content, re.MULTILINE)
            if m2:
                print(f"\n--- {iface} ---")
                print(m2.group(1))
            else:
                print(f"Could not find {iface}")
