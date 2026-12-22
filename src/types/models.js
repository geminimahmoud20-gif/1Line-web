/**
 * Core domain JSDoc type definitions for 1Line CRM & Real Estate Platform.
 * Provides static IntelliSense and a clean migration path to TypeScript.
 */

/**
 * @typedef {'new' | 'contacted' | 'site_visit' | 'negotiating' | 'closing' | 'closed' | 'inactive' | 'lost'} LeadStage
 * @typedef {'hot' | 'warm' | 'cold'} LeadTemperature
 *
 * @typedef {Object} Lead
 * @property {string} id
 * @property {string} [name]
 * @property {string} [phone]
 * @property {string} [whatsapp]
 * @property {LeadStage} [status]
 * @property {LeadTemperature} [temperature]
 * @property {'buyer' | 'seller' | 'investor' | 'broker' | 'account'} [type]
 * @property {string} [area]
 * @property {string} [propertyType]
 * @property {number|string} [budget]
 * @property {number|string} [dealValue]
 * @property {number} [commissionPct]
 * @property {string} [ownerUid]
 * @property {string} [ownerName]
 * @property {string} [assignedTo]
 * @property {string} [notes]
 * @property {string} [nextFollowUpAt]
 * @property {number} [version]
 * @property {Object} [details]
 *
 * @typedef {Object} DealCommission
 * @property {number} value
 * @property {number} pct
 * @property {number} commission
 * @property {number} legal
 * @property {number} gross
 * @property {number} probability
 * @property {number} weighted
 *
 * @typedef {Object} CrmTask
 * @property {string} id
 * @property {string} title
 * @property {string} [leadId]
 * @property {string} [ownerUid]
 * @property {boolean} [done]
 * @property {string} [dueAt]
 *
 * @typedef {Object} Property
 * @property {string} id
 * @property {string} [title]
 * @property {string} [area]
 * @property {string} [type]
 * @property {number} [price]
 * @property {number} [size]
 * @property {string} [status]
 * @property {string} [approval]
 */

export {};
