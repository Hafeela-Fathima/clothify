export default function PlaceholderPage({ title, description }) {
    return (
        <div>
            <div className="page-header">
                <h1>{title}</h1>
                {description && <p>{description}</p>}
            </div>
            <div className="placeholder-card">
                This page will be built in an upcoming step.
            </div>
        </div>
    )
}