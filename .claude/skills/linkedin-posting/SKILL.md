---
name: linkedin-posting
description: Create professional LinkedIn posts for personal branding and thought leadership.
 Use when users ask to write LinkedIn content, posts, or updates for professional branding.
---

## Before Implementation

Gather context to ensure successful implementation:

| Source | Gather |
|--------|--------|
| **Codebase** | Existing content style, previous posts, brand guidelines to align with |
| **Conversation** | User's topic, goals, target audience, key message, call-to-action |
| **Skill References** | LinkedIn best practices, formatting rules, hashtag strategies from `references/` |
| **User Guidelines** | Industry-specific terminology, company voice, personal preferences |

Ensure all required context is gathered before implementing.
Only ask user for THEIR specific requirements (domain expertise is in this skill).

## Clarifications

Capture variable elements for each post:

| Clarify | Why |
|---------|-----|
| **Topic/Purpose** | What the post is about (achievement, insight, news, question) |
| **Key Message** | Core takeaway or value for readers |
| **Target Audience** | Who should read this (industry, role, seniority) |
| **Call-to-Action** | What should readers do (comment, share, connect, visit) |
| **Personal Elements** | Stories, experiences, specific achievements to include |
| **Tags/Mentions** | People or companies to @mention or tag |

Constants encoded in this skill: professional tone, LinkedIn formatting standards, engagement best practices.

## Output Specification

LinkedIn post must include:

| Element | Requirement |
|---------|-------------|
| **Hook** | Strong first 1-2 lines to capture attention |
| **Body** | 300-1,500 words with clear structure (intro → value → insight) |
| **Formatting** | Paragraphs 2-3 lines, whitespace for readability |
| **Hashtags** | 3-5 relevant hashtags (mixed broad + niche) |
| **Media Suggestion** | Recommended image or video to accompany post |
| **CTA** | Clear, specific call-to-action at the end |

## LinkedIn Standards

Follow these platform-specific requirements:

| Requirement | Specification |
|-------------|---------------|
| **Character Limit** | Maximum 3,000 characters (aim for 1,500-2,000 for optimal engagement) |
| **Line Length** | 55-75 characters per line for mobile readability |
| **Paragraphs** | 2-3 lines maximum per paragraph |
| **Links** | First link in post (avoid link mid-post for visibility) |
| **Hashtags** | 3-5 total, place at end of post, mix broad (#Leadership) + niche (#B2BSaaS) |
| **Emojis** | Use sparingly (1-2 max), professional context only |
| **@Mentions** | Tag relevant people/companies early in post |

See `references/` for hashtag strategies, formatting examples, and anti-patterns.

## Professional Tone Guidelines

Maintain authoritative yet accessible voice:

| Principle | Implementation |
|-----------|----------------|
| **Expertise** | Use industry terminology correctly, demonstrate knowledge |
| **Authenticity** | Include personal insights, avoid generic statements |
| **Value-First** | Provide actionable insights, not just opinions |
| **Professionalism** | Avoid slang, overly casual language, or controversial topics |
| **Clarity** | Simple, direct language over complex jargon |

## Implementation Steps

1. **Analyze Requirements**: Review topic, audience, goals from conversation
2. **Develop Hook**: Create compelling opening that addresses pain point or curiosity
3. **Structure Body**: Organize content with clear flow (hook → context → insight → value)
4. **Refine Tone**: Ensure professional language, industry-appropriate terminology
5. **Format for LinkedIn**: Apply paragraph spacing, line length, visual structure
6. **Add Hashtags**: Select 3-5 relevant hashtags based on topic and audience
7. **Craft CTA**: Create specific, action-oriented closing (e.g., "Share your experience in comments")
8. **Suggest Media**: Recommend accompanying visual (image of achievement, data visualization, etc.)
9. **Review Against Standards**: Verify character count, formatting, hashtag placement
10. **Optimize for Engagement**: Test hook readability, ensure scannable structure

## Post-Creation Checklist

Verify quality before delivery:

- [ ] Hook is compelling and relevant to target audience
- [ ] Body provides clear value or actionable insight
- [ ] Post is 300-1,500 words (optimal engagement range)
- [ ] Paragraphs are 2-3 lines maximum
- [ ] Professional tone maintained throughout
- [ ] Industry terminology used correctly
- [ ] 3-5 relevant hashtags included (broad + niche mix)
- [ ] Clear, specific call-to-action at end
- [ ] Media suggestion provided if applicable
- [ ] Character count under 3,000
- [ ] @Mentions properly formatted
- [ ] Link placed strategically (if included)

See `references/engagement-patterns.md` for engagement optimization techniques.
