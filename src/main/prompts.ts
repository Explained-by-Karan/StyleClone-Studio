import { app } from 'electron';
import fs from 'fs';
import path from 'path';
import { PromptTemplates } from '../shared/types';
import { loadSettings } from './store';

function resolvePromptPath(fileName: string): string {
  const candidates = app.isPackaged
    ? [
        path.join(process.resourcesPath, 'prompts', fileName),
        path.join(app.getAppPath(), 'src', 'prompts', fileName),
      ]
    : [
        path.join(app.getAppPath(), 'src', 'prompts', fileName),
        path.join(process.cwd(), 'src', 'prompts', fileName),
      ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return candidates[0];
}

export function getPromptTemplates(): PromptTemplates {
  const stage1Path = resolvePromptPath('stage1_single_video_blueprint.md');
  const stage2Path = resolvePromptPath('stage2_skill_compiler.md');

  const stage1Default = fs.existsSync(stage1Path) ? fs.readFileSync(stage1Path, 'utf8') : '';
  const stage2Default = fs.existsSync(stage2Path) ? fs.readFileSync(stage2Path, 'utf8') : '';

  const settings = loadSettings();

  return {
    stage1Default,
    stage2Default,
    stage1Active: settings.customPromptStage1?.trim() ? settings.customPromptStage1 : stage1Default,
    stage2Active: settings.customPromptStage2?.trim() ? settings.customPromptStage2 : stage2Default,
    stage1Path,
    stage2Path,
  };
}
