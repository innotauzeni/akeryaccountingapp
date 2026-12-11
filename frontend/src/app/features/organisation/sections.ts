/** What is recorded about a company or a branch, grouped as both the profile and the form show it. */
export interface OrgField {
  key: string;
  label: string;
  type?: 'email' | 'tel' | 'date' | 'textarea' | 'checkbox' | 'select';
  options?: 'currencies' | 'categories';
  required?: boolean;
  hint?: string;
  max?: number;
  createOnly?: boolean;
}
export interface OrgSection { title: string; icon: string; fields: OrgField[] }
export type OrgKind = 'companies' | 'branches';

const active: OrgField = { key: 'active', label: 'Active', type: 'checkbox' };

export const SECTIONS: Record<OrgKind, OrgSection[]> = {
  companies: [
    {
      title: 'Basic information', icon: 'list', fields: [
        { key: 'name', label: 'Registered name', required: true, max: 150 },
        { key: 'tradingName', label: 'Trading as', max: 150, hint: 'Printed on documents instead of the registered name' },
        { key: 'code', label: 'Company code', max: 20, hint: 'Leave empty and one is made from the name, such as YAM-0012' },
        { key: 'baseCurrency', label: 'Base currency', type: 'select', options: 'currencies', required: true, createOnly: true },
        { key: 'businessCategoryId', label: 'Business type', type: 'select', options: 'categories' },
        { key: 'address', label: 'Physical address', type: 'textarea', max: 300 },
        active,
      ],
    },
    {
      title: 'Contact information', icon: 'users', fields: [
        { key: 'phone', label: 'Phone', type: 'tel', max: 60 },
        { key: 'email', label: 'Email', type: 'email', max: 190 },
        { key: 'website', label: 'Website', max: 120 },
      ],
    },
    {
      title: 'Legal information', icon: 'shield', fields: [
        { key: 'taxNumber', label: 'TIN', max: 40 },
        { key: 'vatNumber', label: 'VAT number', max: 40 },
        { key: 'bpNumber', label: 'BP number', max: 40 },
        { key: 'taxClearance', label: 'Tax clearance number', max: 40 },
        { key: 'taxClearanceExpiry', label: 'Tax clearance expires', type: 'date' },
        { key: 'tradeLicence', label: 'Trade licence', max: 40 },
      ],
    },
  ],
  branches: [
    {
      title: 'Basic information', icon: 'list', fields: [
        { key: 'name', label: 'Branch name', required: true, max: 150 },
        { key: 'tradingName', label: 'Trading as', max: 150, hint: 'Printed on this branch’s documents and receipts' },
        { key: 'code', label: 'Short code', required: true, max: 20, hint: 'Used in document numbers' },
        { key: 'address', label: 'Physical location', type: 'textarea', max: 300 },
        { key: 'headOffice', label: 'This is the head office', type: 'checkbox' },
        active,
      ],
    },
    {
      title: 'Contact information', icon: 'users', fields: [
        { key: 'phone', label: 'Phone', type: 'tel', max: 60 },
        { key: 'altPhone', label: 'Alternative phone', type: 'tel', max: 60 },
        { key: 'email', label: 'Email', type: 'email', max: 190 },
        { key: 'altEmail', label: 'Alternative email', type: 'email', max: 190 },
      ],
    },
  ],
};
