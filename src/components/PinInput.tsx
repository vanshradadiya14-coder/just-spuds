import { forwardRef, type InputHTMLAttributes } from 'react'

/**
 * A PIN / passkey box the browser never fills in.
 *
 * type="password" made Chrome and Edge offer — and on the shop till, silently
 * type — an old saved password every time the sign-in screen opened (six dots
 * nobody had entered). A text box drawn with dots is not a password field to
 * the browser, so there is nothing to save or fill in.
 */
const PinInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { reveal?: boolean }>(function PinInput(
  { reveal = false, style, inputMode = 'numeric', ...props },
  ref,
) {
  return (
    <input
      {...props}
      ref={ref}
      type="text"
      inputMode={inputMode}
      autoComplete="one-time-code"
      autoCorrect="off"
      autoCapitalize="off"
      spellCheck={false}
      data-lpignore="true"
      data-1p-ignore="true"
      data-bwignore="true"
      data-form-type="other"
      style={{ ...style, ...({ WebkitTextSecurity: reveal ? 'none' : 'disc' } as object) }}
    />
  )
})

export default PinInput
