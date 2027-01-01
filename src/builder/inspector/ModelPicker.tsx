import { useEffect, useId, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { discoveryProviderLabel } from '../../../shared/ai-models';
import { api, errorMessage } from '../../lib/api';

export interface ModelPickerProps {
  /** Current node provider value, such as 'ollama', 'openai', or 'horde'. */
  provider: string;
  /** Saved connection id, when the provider uses one. */
  credentialId: string;
  /** Current model field text. */
  currentModel: string;
  /** Called when the user picks a model from the fetched list. */
  onSelect: (model: string) => void;
}

/**
 * Lists models from the selected provider and fills the model field when the
 * user picks one. Manual model entry always stays available in the field above.
 */
export function ModelPicker({ provider, credentialId, currentModel, onSelect }: ModelPickerProps) {
  const selectId = useId();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [models, setModels] = useState<string[] | null>(null);
  const [selected, setSelected] = useState('');
  const providerName = discoveryProviderLabel(provider);

  useEffect(() => {
    setLoading(false);
    setError(null);
    setModels(null);
    setSelected('');
  }, [provider, credentialId]);

  async function findModels() {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const result = await api.listAiModels({
        provider,
        credentialId: credentialId.trim() || undefined,
      });
      const list = Array.isArray(result.models) ? result.models : [];
      setModels(list);
      setSelected(list.includes(currentModel.trim()) ? currentModel.trim() : '');
    } catch (err) {
      setModels(null);
      setSelected('');
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  function pickModel(value: string) {
    setSelected(value);
    if (value) onSelect(value);
  }

  return (
    <div
      className="insp-field"
      role="group"
      aria-label={`Find ${providerName} models`}
      data-model-picker={provider}
    >
      <div className="insp-cred-foot">
        <span>
          {provider === 'ollama'
            ? 'List installed models from Ollama.'
            : 'List models from your saved connection.'}
        </span>
        <button
          type="button"
          className="insp-add-btn"
          onClick={findModels}
          disabled={loading}
          aria-busy={loading}
        >
          <RefreshCw size={13} aria-hidden="true" />
          {loading ? 'Finding models…' : 'Find models'}
        </button>
      </div>

      {error && (
        <p className="tag-editor-error" role="alert">
          {error}
        </p>
      )}

      {models !== null && models.length === 0 && !error && (
        <p className="insp-help" role="status">
          {provider === 'ollama'
            ? 'No models found. Check that Ollama is running, then pull a model first.'
            : 'No models found. Check that the provider is running and your connection is right.'}
        </p>
      )}

      {models !== null && models.length > 0 && (
        <>
          <label className="insp-label" htmlFor={selectId}>
            Available models <span className="insp-optional">{models.length} found</span>
          </label>
          <select
            id={selectId}
            className="insp-select"
            value={selected}
            onChange={(event) => pickModel(event.target.value)}
            aria-label={`Available ${providerName} models`}
          >
            <option value="">Choose a model…</option>
            {models.map((model) => (
              <option key={model} value={model}>
                {model}
              </option>
            ))}
          </select>
        </>
      )}

      <p className="insp-help">
        Model discovery only reads the list. Manual entry above always works
        {currentModel.trim() ? ` — current model: ${currentModel.trim()}.` : '.'}
      </p>
    </div>
  );
}
