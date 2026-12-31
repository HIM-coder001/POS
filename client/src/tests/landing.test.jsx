import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import LandingExperience from '../pages/LandingExperience';
import { INDUSTRIES } from '../config/industries';

function renderLanding() {
  return render(
    <MemoryRouter>
      <LandingExperience />
    </MemoryRouter>
  );
}

describe('LandingExperience page', () => {
  it('links the primary calls to action to register and login', () => {
    renderLanding();

    expect(screen.getByRole('heading', { level: 1, name: /A faster counter/i })).toBeTruthy();
    const registerLinks = screen.getAllByRole('link', { name: /Create your workspace/i });
    expect(registerLinks.length).toBeGreaterThan(0);
    registerLinks.forEach((link) => expect(link.getAttribute('href')).toBe('/register'));
    const loginLinks = screen.getAllByRole('link', { name: /^Sign in$/ });
    expect(loginLinks.length).toBeGreaterThan(0);
    loginLinks.forEach((link) => expect(link.getAttribute('href')).toBe('/login'));
    expect(screen.getByText('Illustrative checkout screen')).toBeTruthy();
  });

  it('lists every configured industry and its workflow modules', () => {
    renderLanding();

    expect(screen.getByText('Supermarket & Grocery')).toBeTruthy();
    expect(screen.getByText('Liquor & Beverages')).toBeTruthy();
    expect(INDUSTRIES).toHaveLength(10);
    expect(screen.getByText('Age Verification')).toBeTruthy();
    expect(screen.getByText('Bulk & Fractional Units')).toBeTruthy();
  });

  it('toggles FAQ answers through the accordion buttons', () => {
    renderLanding();

    const first = screen.getByRole('button', { name: /What is Duka POS\?/ });
    const second = screen.getByRole('button', { name: /Which businesses can use Duka\?/ });
    expect(first.getAttribute('aria-expanded')).toBe('true');
    expect(second.getAttribute('aria-expanded')).toBe('false');
    expect(document.getElementById(first.getAttribute('aria-controls')).textContent).toContain(
      'Duka is a point-of-sale and business management system'
    );

    fireEvent.click(second);
    expect(second.getAttribute('aria-expanded')).toBe('true');
    expect(first.getAttribute('aria-expanded')).toBe('false');
    expect(document.getElementById(second.getAttribute('aria-controls')).textContent).toContain(
      'supermarkets and general retail'
    );
    expect(document.getElementById(first.getAttribute('aria-controls'))).toBeNull();

    fireEvent.click(second);
    expect(second.getAttribute('aria-expanded')).toBe('false');
  });

  it('shows pricing plans and links each plan to signup with billing details', () => {
    renderLanding();

    expect(screen.getByRole('heading', { name: 'Simple pricing for every counter.' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Choose Starter/i }).getAttribute('href')).toBe(
      '/register?plan=starter&billing=monthly'
    );
    expect(screen.getByRole('link', { name: /Choose Enterprise/i }).getAttribute('href')).toBe(
      '/register?plan=enterprise&billing=monthly'
    );

    fireEvent.click(screen.getByRole('button', { name: /Yearly/i }));
    expect(screen.getByRole('link', { name: /Choose Professional/i }).getAttribute('href')).toBe(
      '/register?plan=professional&billing=yearly'
    );
    expect(screen.getByText(/KES 35,000/)).toBeTruthy();
  });

  it('opens and closes the mobile navigation menu', () => {
    renderLanding();

    const toggle = screen.getByRole('button', { name: 'Open menu' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('navigation', { name: 'Mobile navigation' })).toBeNull();

    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Close menu' }).getAttribute('aria-expanded')).toBe('true');
    const mobileNav = screen.getByRole('navigation', { name: 'Mobile navigation' });
    expect(mobileNav).toBeTruthy();

    fireEvent.click(within(mobileNav).getByRole('link', { name: 'FAQ' }));
    expect(screen.queryByRole('navigation', { name: 'Mobile navigation' })).toBeNull();
  });

  it('contains no corrupted characters', () => {
    renderLanding();
    expect(document.body.textContent).not.toMatch(/â€|Â·|Ã—|Â©/);
  });
});
