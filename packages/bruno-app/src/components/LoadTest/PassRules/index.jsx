import React from 'react';
import { IconPlus, IconX } from '@tabler/icons';
import Button from 'ui/Button/index';
import Checkbox from 'ui/Checkbox';
import SelectMenu from '../SelectMenu';
import { RULE_METRICS, RULE_OPERATORS, newRule, unitOf, withMetric } from '../rules';

/**
 * The Fail conditions rules: a metric, below/above a value, for the whole test or
 * one request, optionally stopping the run as soon as the rule fails.
 * Two lines per rule, so it fits the Setup tab's settings column.
 */
const PassRules = ({ rules, scopes, onChange, disabled }) => {
  const update = (id, changes) => onChange(rules.map((rule) => (rule.id === id ? { ...rule, ...changes } : rule)));
  const scopeList = (rule) => (scopes.some((option) => option.value === rule.scope)
    ? scopes
    : [...scopes, { value: rule.scope, label: `${rule.scope.replace(/^request:/, '')} (not in this test)` }]);

  return (
    <div className="pass-rules flex flex-col gap-3" data-testid="load-test-rules">
      {rules.length === 0 ? (
        <div className="pass-rules-empty text-sm text-muted">No rules yet, so every run passes. Add one, for example P95 response below 500 ms.</div>
      ) : (
        <div className="pass-rules-list" role="list" aria-label="Fail conditions">
          {rules.map((rule, index) => (
            <div key={rule.id} className="pass-rule" role="listitem" data-testid="load-test-rule">
              <span className="pass-rule-metric">
                <SelectMenu value={rule.metric} options={RULE_METRICS} disabled={disabled} onChange={(metric) => update(rule.id, withMetric(rule, metric))} testId={`load-test-rule-metric-${index}`} ariaLabel="Metric" />
              </span>
              <span className="pass-rule-op">
                <SelectMenu value={rule.op} options={RULE_OPERATORS} disabled={disabled} onChange={(op) => update(rule.id, { op })} testId={`load-test-rule-op-${index}`} ariaLabel="Must be" />
              </span>
              <span className="pass-rule-value flex items-stretch min-w-0">
                <input
                  className="textbox w-full with-suffix"
                  type="number"
                  min={0}
                  step="any"
                  value={rule.value}
                  disabled={disabled}
                  onChange={(event) => update(rule.id, { value: event.target.value })}
                  aria-label="Limit"
                  data-testid={`load-test-rule-value-${index}`}
                />
                <span className="suffix">{unitOf(rule.metric)}</span>
              </span>
              <button type="button" className="pass-rule-remove" disabled={disabled} onClick={() => onChange(rules.filter((entry) => entry.id !== rule.id))} aria-label="Remove rule" title="Remove rule" data-testid={`load-test-rule-remove-${index}`}>
                <IconX size={14} strokeWidth={1.5} />
              </button>
              <span className="pass-rule-scope">
                <span className="pass-rule-scope-label">for</span>
                <SelectMenu value={rule.scope || 'test'} options={scopeList(rule)} searchable disabled={disabled} onChange={(scope) => update(rule.id, { scope })} testId={`load-test-rule-scope-${index}`} ariaLabel="Applies to" />
              </span>
              <span className="pass-rule-abort" title="Stop the run as soon as this rule fails (checked every second after the first 10 seconds)">
                <Checkbox size="sm" checked={Boolean(rule.abortOnFail)} disabled={disabled} onChange={(event) => update(rule.id, { abortOnFail: event.target.checked })} label="Stop early" data-testid={`load-test-rule-abort-${index}`} />
              </span>
            </div>
          ))}
        </div>
      )}
      <div>
        <Button size="sm" variant="outline" color="secondary" icon={<IconPlus size={14} />} disabled={disabled} onClick={() => onChange([...rules, newRule()])} data-testid="load-test-rule-add">
          Add rule
        </Button>
      </div>
      <div className="text-xs text-muted">
        The run passes when every rule holds at the end. Tick "Stop early" to end the run as soon as that rule fails (after the first 10 seconds), which is how a test finds the point where the system gives way.
      </div>
    </div>
  );
};

export default PassRules;
