import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { KeyRound } from 'lucide-react'
import { deleteMyAccount } from '../services/api'
import { useAuth } from '../context/AuthContext'
import Card from './ui/Card'
import Button from './ui/Button'
import FormField from './ui/FormField'
import Alert from './ui/Alert'

// Self-service account deletion (patients). Google Play requires the same in
// the mobile app; what's erased must match backend/app/services/account_deletion.py
// and public/delete-account.html.
const ERASED = ['Your login and profile', 'All your scans and their photos', 'Treatment plans, messages and appointments']

export default function DeleteAccountCard() {
  const { logout } = useAuth()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')

  const cancel = () => {
    setOpen(false)
    setPassword('')
    setError('')
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setDeleting(true)
    setError('')
    try {
      await deleteMyAccount(password)
      qc.clear()
      logout()
      navigate('/login', { replace: true })
    } catch (err) {
      const detail = err.response?.data?.detail
      setError(typeof detail === 'string' ? detail : "Couldn't delete your account. Check your connection and try again.")
      setDeleting(false)
    }
  }

  return (
    <Card className="border-red-200 dark:border-red-900/50">
      <h2 className="text-sm font-semibold text-red-700 dark:text-red-400 mb-2">Delete account</h2>
      {!open ? (
        <>
          <p className="text-sm text-gray-600 dark:text-gray-300 mb-4">Permanently erase your ClearSkin AI account and everything in it.</p>
          <Button type="button" variant="danger" size="sm" onClick={() => setOpen(true)}>
            Delete my account
          </Button>
        </>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="text-sm text-gray-600 dark:text-gray-300">
            <p className="mb-1">This can't be undone. The following are erased immediately:</p>
            <ul className="list-disc pl-5 space-y-0.5 text-gray-800 dark:text-gray-200">
              {ERASED.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
          {error && <Alert variant="error" title={error} />}
          <FormField
            label="Enter your password to confirm"
            icon={KeyRound}
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={deleting}
          />
          <div className="flex items-center gap-3">
            <Button
              type="submit"
              size="sm"
              disabled={!password || deleting}
              className="!bg-red-600 hover:!bg-red-700 !text-white"
            >
              {deleting ? 'Deleting...' : 'Permanently delete my account'}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={cancel} disabled={deleting}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </Card>
  )
}
