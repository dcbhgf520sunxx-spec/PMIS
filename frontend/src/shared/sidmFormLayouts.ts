import shared from '../../../shared/sidm-form-layouts.json';
import type { TemplateFormLayout } from '../components/admin/TemplateFormPage';

export function getSidmFormLayout(command: keyof typeof shared.operations): TemplateFormLayout {
  return shared.forms[shared.operations[command] as keyof typeof shared.forms];
}
