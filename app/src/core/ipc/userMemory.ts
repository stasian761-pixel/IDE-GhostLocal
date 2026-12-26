import { invoke } from '@tauri-apps/api/core';

export type UserMemoryKind = 'action_rule' | 'positive_experience';

export interface UserBehavioralMemoryDto {
  id: string;
  kind: UserMemoryKind | string;
  triggerContext: string;
  behaviorRule: string;
  exampleResponse: string | null;
  keywords: string[];
  confidenceScore: number;
  usedCount: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SaveUserMemoryInput {
  kind: UserMemoryKind;
  triggerContext: string;
  behaviorRule: string;
  exampleResponse?: string | null;
  keywords?: string[] | null;
}

export async function listUserMemories(): Promise<UserBehavioralMemoryDto[]> {
  return invoke<UserBehavioralMemoryDto[]>('cmd_user_memory_list');
}

export async function saveUserMemory(input: SaveUserMemoryInput): Promise<UserBehavioralMemoryDto> {
  return invoke<UserBehavioralMemoryDto>('cmd_user_memory_save', { input });
}

export async function deleteUserMemory(id: string): Promise<boolean> {
  return invoke<boolean>('cmd_user_memory_delete', { id });
}
