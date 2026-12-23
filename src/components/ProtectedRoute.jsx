import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

export default function ProtectedRoute({ children, roles }) {
    const { loading, profile } = useAuth()
    const location = useLocation()

    if (loading) {
        return (
            <div className="page-loader" role="status" aria-label="Loading">
                <span className="spinner spinner-dark" />
            </div>
        )
    }

    if (!profile) {
        return <Navigate to="/login" replace state={{ from: location }} />
    }

    if (roles && !roles.includes(profile.role)) {
        return <Navigate to="/dashboard" replace />
    }

    return children
}