"""
OTHRYS Fleet Sentinel - Live vital checks for services.

This module provides health monitoring for OTHRYS services,
checking privacy compliance, legal pages, and other vital signs.
"""

import unittest
from unittest.mock import patch, MagicMock
import urllib.request
import urllib.error
from typing import Dict, List, Optional, Tuple
import json
import time


class VitalCheckResult:
    """Result of a vital check."""
    
    def __init__(self, name: str, passed: bool, message: str = "", 
                 response_code: Optional[int] = None, 
                 response_time_ms: Optional[float] = None):
        self.name = name
        self.passed = passed
        self.message = message
        self.response_code = response_code
        self.response_time_ms = response_time_ms
    
    def to_dict(self) -> Dict:
        return {
            "name": self.name,
            "passed": self.passed,
            "message": self.message,
            "response_code": self.response_code,
            "response_time_ms": self.response_time_ms
        }


class FleetSentinel:
    """
    Fleet Sentinel monitors OTHRYS services for vital health indicators.
    
    Checks include:
    - Privacy & Legal compliance
    - Service availability
    - Response time thresholds
    """
    
    DEFAULT_TIMEOUT = 30  # seconds
    DEFAULT_USER_AGENT = "OTHRYS-Fleet-Sentinel/1.0"
    
    def __init__(self, timeout: int = DEFAULT_TIMEOUT, 
                 user_agent: str = DEFAULT_USER_AGENT):
        self.timeout = timeout
        self.user_agent = user_agent
        self._last_results: Dict[str, VitalCheckResult] = {}
    
    def check_url(self, url: str, expected_codes: List[int] = None,
                  follow_redirects: bool = True) -> VitalCheckResult:
        """
        Check if a URL is accessible and returns expected status codes.
        
        Args:
            url: The URL to check
            expected_codes: List of acceptable HTTP status codes (default: [200])
            follow_redirects: Whether to follow redirects
            
        Returns:
            VitalCheckResult with check outcome
        """
        if expected_codes is None:
            expected_codes = [200]
        
        start_time = time.time()
        
        try:
            request = urllib.request.Request(
                url,
                headers={'User-Agent': self.user_agent}
            )
            
            # Handle redirect following
            if not follow_redirects:
                # Create a custom opener that doesn't follow redirects
                class NoRedirectHandler(urllib.request.HTTPRedirectHandler):
                    def redirect_request(self, req, fp, code, msg, headers, newurl):
                        return None
                
                opener = urllib.request.build_opener(NoRedirectHandler)
            else:
                opener = urllib.request.build_opener()
            
            response = opener.open(request, timeout=self.timeout)
            response_code = response.getcode()
            response_time = (time.time() - start_time) * 1000  # Convert to ms
            
            result = VitalCheckResult(
                name=f"url_check:{url}",
                passed=response_code in expected_codes,
                message=f"HTTP {response_code}",
                response_code=response_code,
                response_time_ms=response_time
            )
            
        except urllib.error.HTTPError as e:
            response_time = (time.time() - start_time) * 1000
            result = VitalCheckResult(
                name=f"url_check:{url}",
                passed=e.code in expected_codes,
                message=f"HTTP {e.code}: {e.reason}",
                response_code=e.code,
                response_time_ms=response_time
            )
            
        except urllib.error.URLError as e:
            response_time = (time.time() - start_time) * 1000
            result = VitalCheckResult(
                name=f"url_check:{url}",
                passed=False,
                message=f"URL Error: {e.reason}",
                response_code=None,
                response_time_ms=response_time
            )
            
        except Exception as e:
            response_time = (time.time() - start_time) * 1000
            result = VitalCheckResult(
                name=f"url_check:{url}",
                passed=False,
                message=f"Error: {str(e)}",
                response_code=None,
                response_time_ms=response_time
            )
        
        self._last_results[result.name] = result
        return result
    
    def check_privacy_page(self, privacy_url: str) -> VitalCheckResult:
        """
        Check if privacy page is accessible and valid.
        
        For privacy compliance, we expect:
        - HTTP 200 (OK)
        - Valid content (not a payment/redirect page)
        
        Args:
            privacy_url: URL to the privacy policy page
            
        Returns:
            VitalCheckResult indicating privacy page health
        """
        result = self.check_url(privacy_url, expected_codes=[200])
        
        if not result.passed:
            result.message = f"Privacy page check failed: {result.message}"
        else:
            result.message = "Privacy page accessible"
        
        return result
    
    def check_service_vitals(self, service_name: str, 
                             base_url: str,
                             privacy_path: str = "/legal/privacy") -> Dict[str, VitalCheckResult]:
        """
        Run all vital checks for a service.
        
        Args:
            service_name: Name of the service
            base_url: Base URL of the service
            privacy_path: Path to privacy policy
            
        Returns:
            Dictionary of check name to result
        """
        results = {}
        
        # Check privacy page
        privacy_url = f"{base_url.rstrip('/')}{privacy_path}"
        results['privacy'] = self.check_privacy_page(privacy_url)
        
        # Check main service availability
        results['service'] = self.check_url(base_url, expected_codes=[200, 301, 302])
        
        self._last_results.update(results)
        return results
    
    def get_last_result(self, check_name: str) -> Optional[VitalCheckResult]:
        """Get the last result for a specific check."""
        return self._last_results.get(check_name)
    
    def get_all_last_results(self) -> Dict[str, VitalCheckResult]:
        """Get all last results."""
        return dict(self._last_results)


# Service configurations
SERVICES = {
    "ShrinkMyPhoto": {
        "base_url": "https://shrinkmyphoto.othrys.be/",
        "privacy_path": "/legal/privacy",
        "expected_privacy_codes": [200]
    }
}


def run_fleet_sentinel() -> Dict[str, Dict[str, VitalCheckResult]]:
    """
    Run vital checks on all configured services.
    
    Returns:
        Dictionary mapping service names to their check results
    """
    sentinel = FleetSentinel()
    all_results = {}
    
    for service_name, config in SERVICES.items():
        results = sentinel.check_service_vitals(
            service_name=service_name,
            base_url=config["base_url"],
            privacy_path=config["privacy_path"]
        )
        all_results[service_name] = results
    
    return all_results


def main():
    """Main entry point for fleet sentinel."""
    results = run_fleet_sentinel()
    
    print("Fleet Sentinel Results:")
    print("=" * 50)
    
    for service_name, checks in results.items():
        print(f"\n{service_name}:")
        for check_name, result in checks.items():
            status = "PASS" if result.passed else "FAIL"
            print(f"  {check_name}: [{status}] {result.message}")
    
    return results


if __name__ == "__main__":
    main()


# ============================================================================
# Tests
# ============================================================================

class TestFleetSentinel(unittest.TestCase):
    """Tests for FleetSentinel class."""
    
    def setUp(self):
        """Set up test fixtures."""
        self.sentinel = FleetSentinel(timeout=5)
    
    @patch('urllib.request.build_opener')
    def test_check_url_success(self, mock_build_opener):
        """Test successful URL check."""
        # Mock the opener and response
        mock_opener = MagicMock()
        mock_response = MagicMock()
        mock_response.getcode.return_value = 200
        mock_opener.open.return_value = mock_response
        mock_build_opener.return_value = mock_opener
        
        result = self.sentinel.check_url("https://example.com")
        
        self.assertTrue(result.passed)
        self.assertEqual(result.response_code, 200)
        self.assertIsNotNone(result.response_time_ms)
    
    @patch('urllib.request.build_opener')
    def test_check_url_http_error(self, mock_build_opener):
        """Test URL check with HTTP error."""
        import urllib.error
        
        mock_opener = MagicMock()
        mock_opener.open.side_effect = urllib.error.HTTPError(
            "https://example.com", 402, "Payment Required", {}, None
        )
        mock_build_opener.return_value = mock_opener
        
        result = self.sentinel.check_url("https://example.com", expected_codes=[402])
        
        self.assertTrue(result.passed)
        self.assertEqual(result.response_code, 402)
    
    @patch('urllib.request.build_opener')
    def test_check_url_unexpected_code(self, mock_build_opener):
        """Test URL check with unexpected status code."""
        mock_opener = MagicMock()
        mock_response = MagicMock()
        mock_response.getcode.return_value = 402
        mock_opener.open.return_value = mock_response
        mock_build_opener.return_value = mock_opener
        
        result = self.sentinel.check_url("https://example.com")
        
        self.assertFalse(result.passed)
        self.assertEqual(result.response_code, 402)
    
    @patch('urllib.request.build_opener')
    def test_check_privacy_page_success(self, mock_build_opener):
        """Test privacy page check success."""
        mock_opener = MagicMock()
        mock_response = MagicMock()
        mock_response.getcode.return_value = 200
        mock_opener.open.return_value = mock_response
        mock_build_opener.return_value = mock_opener
        
        result = self.sentinel.check_privacy_page("https://example.com/legal/privacy")
        
        self.assertTrue(result.passed)
        self.assertIn("accessible", result.message)
    
    @patch('urllib.request.build_opener')
    def test_check_privacy_page_402(self, mock_build_opener):
        """Test privacy page check with 402 Payment Required."""
        import urllib.error
        
        mock_opener = MagicMock()
        mock_opener.open.side_effect = urllib.error.HTTPError(
            "https://example.com/legal/privacy", 402, "Payment Required", {}, None
        )
        mock_build_opener.return_value = mock_opener
        
        result = self.sentinel.check_privacy_page("https://example.com/legal/privacy")
        
        # 402 is NOT an acceptable code for privacy page
        self.assertFalse(result.passed)
        self.assertEqual(result.response_code, 402)
    
    @patch('urllib.request.build_opener')
    def test_check_service_vitals(self, mock_build_opener):
        """Test full service vital checks."""
        mock_opener = MagicMock()
        mock_response = MagicMock()
        mock_response.getcode.return_value = 200
        mock_opener.open.return_value = mock_response
        mock_build_opener.return_value = mock_opener
        
        results = self.sentinel.check_service_vitals(
            service_name="TestService",
            base_url="https://test.example.com/",
            privacy_path="/legal/privacy"
        )
        
        self.assertIn('privacy', results)
        self.assertIn('service', results)
        self.assertTrue(results['privacy'].passed)
    
    def test_vital_check_result_to_dict(self):
        """Test VitalCheckResult serialization."""
        result = VitalCheckResult(
            name="test_check",
            passed=True,
            message="Success",
            response_code=200,
            response_time_ms=150.5
        )
        
        d = result.to_dict()
        
        self.assertEqual(d['name'], "test_check")
        self.assertTrue(d['passed'])
        self.assertEqual(d['message'], "Success")
        self.assertEqual(d['response_code'], 200)
        self.assertEqual(d['response_time_ms'], 150.5)
    
    @patch('urllib.request.build_opener')
    def test_check_url_url_error(self, mock_build_opener):
        """Test URL check with connection error."""
        import urllib.error
        
        mock_opener = MagicMock()
        mock_opener.open.side_effect = urllib.error.URLError("Connection refused")
        mock_build_opener.return_value = mock_opener
        
        result = self.sentinel.check_url("https://example.com")
        
        self.assertFalse(result.passed)
        self.assertIsNone(result.response_code)
        self.assertIn("URL Error", result.message)


class TestShrinkMyPhotoPrivacyCheck(unittest.TestCase):
    """Specific tests for ShrinkMyPhoto privacy check issue #13."""
    
    def setUp(self):
        """Set up test fixtures."""
        self.sentinel = FleetSentinel(timeout=5)
    
    @patch('urllib.request.build_opener')
    def test_shrinkmyphoto_privacy_402_should_fail(self, mock_build_opener):
        """
        Test that ShrinkMyPhoto privacy page returning 402 fails the check.
        
        This is the core issue from #13: privacy link returning HTTP 402
        should be detected as a failure.
        """
        import urllib.error
        
        mock_opener = MagicMock()
        mock_opener.open.side_effect = urllib.error.HTTPError(
            "https://shrinkmyphoto.othrys.be/legal/privacy",
            402,
            "Payment Required",
            {},
            None
        )
        mock_build_opener.return_value = mock_opener
        
        result = self.sentinel.check_privacy_page(
            "https://shrinkmyphoto.othrys.be/legal/privacy"
        )
        
        # 402 should NOT pass the privacy check
        self.assertFalse(result.passed, 
            "Privacy check should fail when returning 402 Payment Required")
        self.assertEqual(result.response_code, 402)
    
    @patch('urllib.request.build_opener')
    def test_shrinkmyphoto_privacy_200_should_pass(self, mock_build_opener):
        """
        Test that ShrinkMyPhoto privacy page returning 200 passes the check.
        """
        mock_opener = MagicMock()
        mock_response = MagicMock()
        mock_response.getcode.return_value = 200
        mock_opener.open.return_value = mock_response
        mock_build_opener.return_value = mock_opener
        
        result = self.sentinel.check_privacy_page(
            "https://shrinkmyphoto.othrys.be/legal/privacy"
        )
        
        self.assertTrue(result.passed,
            "Privacy check should pass when returning 200 OK")
        self.assertEqual(result.response_code, 200)


class TestRunFleetSentinel(unittest.TestCase):
    """Tests for the run_fleet_sentinel function."""
    
    @patch('agents.fleet_sentinel.FleetSentinel.check_service_vitals')
    def test_run_fleet_sentinel_returns_results(self, mock_check):
        """Test that run_fleet_sentinel returns proper results."""
        mock_result = {
            'privacy': VitalCheckResult('privacy', True, 'OK', 200, 100.0),
            'service': VitalCheckResult('service', True, 'OK', 200, 150.0)
        }
        mock_check.return_value = mock_result
        
        results = run_fleet_sentinel()
        
        self.assertIn('ShrinkMyPhoto', results)
        self.assertIn('privacy', results['ShrinkMyPhoto'])
        self.assertIn('service', results['ShrinkMyPhoto'])


if __name__ == "__main__":
    unittest.main()
