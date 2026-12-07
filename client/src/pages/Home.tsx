import { ArrowRight } from 'lucide-react'
import { AppIcon, type AppIconName } from '../components/ui'

const modules = [
  { title: 'Data Uploads', description: 'Upload questionnaires, skill cluster mappings, the employee directory and BOLT course mappings from Excel workbooks.', icon: 'skills', href: '#/admin/uploads', status: 'Available' },
  { title: 'Skill Framework Setup', description: 'Define business unit skills, rating scales, questions, scoring rules and publish the assessment standard. Create assessment periods, assign employees and track manager and employee completion.', icon: 'skill-framework', href: '#/admin/start', status: 'Available' },
  { title: 'Learning Actions', description: 'Connect identified skill gaps to courses, development plans and follow-up assessments.', icon: 'learning-actions', status: 'Coming soon' },
  { title: 'Talent Insights', description: 'View capability coverage, proficiency distribution, critical gaps and department trends.', icon: 'talent-insights', status: 'Coming soon' },
] satisfies { title: string; description: string; icon: AppIconName; href?: string; status: string }[]

export function Home() {
  return <>
    <div className="page stack">
      <section aria-labelledby="modules-title">
        <h1 id="modules-title" className="home-section-title">
          Talent development hub <span>Build frameworks and close capability gaps</span>
        </h1>
        <div className="module-grid module-grid-home">
          {modules.map((module) => {
            const content = <><span className="module-top"><span className={`module-status ${module.href ? 'module-status-live' : ''}`}>{module.status}</span><AppIcon name={module.icon} size={104} className="module-icon-right" /></span><span><strong className="module-title">{module.title}</strong><span className="module-description">{module.description}</span></span><span className="module-action">{module.href ? <>Open module <ArrowRight size={14} /></> : 'Not yet available'}</span></>
            return module.href ? <a key={module.title} className="module-card" href={module.href}>{content}</a> : <article key={module.title} className="module-card module-card-disabled" aria-disabled="true">{content}</article>
          })}
        </div>
      </section>
    </div>
  </>
}
