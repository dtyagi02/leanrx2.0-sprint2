// Renders a grid of labeled form fields from a small config array, so every
// admin "add/edit" modal (subjects, topics, questions, resources) looks and
// behaves the same without four almost-identical forms.
//
// field = {
//   name: 'title',            key on the draft object
//   label: 'Title',
//   type: 'text' | 'textarea' | 'select' | 'number',
//   required: true,
//   options: ['A', 'B'] or [{ value: 'a', label: 'A' }], only for type: 'select'
//   full: true                 span both grid columns
// }

export function RecordForm({ fields, draft, onChange }) {
  return (
    <div className="form-grid">
      {fields.map((field) => (
        <label key={field.name} className={`field ${field.full ? 'full' : ''}`}>
          {field.label}
          {field.required && <span aria-hidden="true"> *</span>}
          {renderInput(field, draft, onChange)}
        </label>
      ))}
    </div>
  );
}

function renderInput(field, draft, onChange) {
  const value = draft[field.name] ?? '';
  const update = (newValue) => onChange({ ...draft, [field.name]: newValue });

  if (field.type === 'textarea') {
    return (
      <textarea
        required={field.required}
        value={value}
        onChange={(e) => update(e.target.value)}
      />
    );
  }

  if (field.type === 'select') {
    return (
      <select required={field.required} value={value} onChange={(e) => update(e.target.value)}>
        <option value="">Select&hellip;</option>
        {field.options.map((option) => (
          <option key={typeof option === 'string' ? option : option.value} value={typeof option === 'string' ? option : option.value}>
            {typeof option === 'string' ? option : option.label}
          </option>
        ))}
      </select>
    );
  }

  return (
    <input
      required={field.required}
      type={field.type === 'number' ? 'number' : 'text'}
      value={value}
      onChange={(e) => update(field.type === 'number' ? Number(e.target.value) : e.target.value)}
    />
  );
}
