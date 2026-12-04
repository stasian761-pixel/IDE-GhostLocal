import type React from 'react';
import { ChatGitMenu } from './ChatGitMenu';
import { ProjectSwitcherMenu } from './ProjectSwitcherMenu';

export interface ChatTopBarProps {
  projectPath: string | null;
  projectName: string;
}

export const ChatTopBar: React.FC<ChatTopBarProps> = ({ projectPath, projectName }) => (
  <div className="relative mb-2 flex flex-wrap items-center gap-1.5 select-none min-w-0 max-w-full">
    <ProjectSwitcherMenu projectPath={projectPath} projectName={projectName} />
    <ChatGitMenu projectPath={projectPath} />
  </div>
);
